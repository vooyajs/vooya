//! Authoring macros which emit versioned, build-time Vooya schema records.

use proc_macro::TokenStream;
use quote::{format_ident, quote};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use syn::punctuated::Punctuated;
use syn::spanned::Spanned;
use syn::{
    Attribute, Data, DeriveInput, Expr, Fields, FnArg, ImplItem, ItemFn, ItemImpl, ItemStruct,
    ItemTrait, Lit, LitStr, MetaNameValue, Pat, TraitItem, Type, parse_macro_input,
};
use syn::{
    Token, braced,
    parse::{Parse, ParseStream, Parser},
};

const SCHEMA_VERSION: u32 = 2;

#[proc_macro_attribute]
pub fn props(attribute: TokenStream, input: TokenStream) -> TokenStream {
    let item = parse_macro_input!(input as ItemStruct);
    let name = item.ident.to_string();
    let metadata = match schema_metadata(attribute, &name, item.span().file()) {
        Ok(id) => id,
        Err(error) => return error.into_compile_error().into(),
    };
    let mut expressions = SchemaExpressions::default();
    let fields = item
        .fields
        .iter()
        .filter_map(|field| {
            field.ident.as_ref().map(|ident| {
                json!({
                    "name": ident.to_string(),
                    "type": type_name(&field.ty),
                    "abi": expressions.ty(&field.ty, AbiDirection::From, None),
                })
            })
        })
        .collect::<Vec<_>>();
    let record = json!({
        "version": SCHEMA_VERSION,
        "kind": "props",
        "id": metadata.id,
        "name": item.ident.to_string(),
        "group": metadata.group,
        "fields": fields,
    });
    emit_typed_schema(item, record, "props", expressions)
}

#[proc_macro_attribute]
pub fn events(attribute: TokenStream, input: TokenStream) -> TokenStream {
    let mut item = parse_macro_input!(input as ItemTrait);
    item.attrs.push(syn::parse_quote!(#[allow(dead_code)]));
    let name = item.ident.to_string();
    let metadata = match schema_metadata(attribute, &name, item.span().file()) {
        Ok(id) => id,
        Err(error) => return error.into_compile_error().into(),
    };
    let mut expressions = SchemaExpressions::default();
    let methods = item
        .items
        .iter()
        .filter_map(|member| match member {
            TraitItem::Fn(method) => Some(json!({
                "name": method.sig.ident.to_string(),
                "params": expressions.parameters(&method.sig.inputs, AbiDirection::To, None),
            })),
            _ => None,
        })
        .collect::<Vec<_>>();
    let record = json!({
        "version": SCHEMA_VERSION,
        "kind": "events",
        "id": metadata.id,
        "name": item.ident.to_string(),
        "group": metadata.group,
        "methods": methods,
    });
    emit_typed_schema(item, record, "events", expressions)
}

#[proc_macro_attribute]
pub fn component(attribute: TokenStream, input: TokenStream) -> TokenStream {
    let mut item = parse_macro_input!(input as ItemFn);
    item.attrs.push(syn::parse_quote!(#[allow(non_snake_case)]));
    let name = item.sig.ident.to_string();
    let function_name = item.sig.ident.clone();
    let metadata = match component_metadata(attribute, &name, item.span().file()) {
        Ok(id) => id,
        Err(error) => return error.into_compile_error().into(),
    };
    let styles = match component_styles(&item.attrs) {
        Ok(styles) => styles,
        Err(error) => return error.into_compile_error().into(),
    };
    item.attrs.retain(|attribute| {
        if !attribute.path().is_ident("doc") {
            return true;
        }
        let text = attribute
            .meta
            .require_name_value()
            .ok()
            .and_then(|meta| match &meta.value {
                Expr::Lit(expression) => match &expression.lit {
                    Lit::Str(value) => Some(value.value()),
                    _ => None,
                },
                _ => None,
            });
        !text.is_some_and(|value| value.starts_with("__voo_style:"))
    });
    let record = json!({
        "version": SCHEMA_VERSION,
        "kind": "component",
        "id": metadata.id,
        "name": item.sig.ident.to_string(),
        "group": metadata.group,
        "params": parameters(&item.sig.inputs),
        "return": return_type(&item.sig.output),
        "styles": styles,
        "update": metadata.update.as_ref().map(|_| "in-place"),
    });
    let schema: proc_macro2::TokenStream = emit_schema(item.clone(), record, "component").into();
    let Some(props_type) = component_parameters(&item) else {
        return syn::Error::new_spanned(
            item.sig,
            "#[voo::component] requires `(&vooya::View, Props) -> Result<vooya::ViewElement, JsValue>`",
        )
        .into_compile_error()
        .into();
    };
    let return_text = return_type(&item.sig.output);
    if !return_text.contains("Result") || !return_text.contains("ViewElement") {
        return syn::Error::new_spanned(
            item.sig.output,
            "#[voo::component] must return `Result<vooya::ViewElement, JsValue>`",
        )
        .into_compile_error()
        .into();
    }
    let stem = snake_case_ident(&name);
    let mount_name = format_ident!("voo_{}_mount", stem);
    let update_name = format_ident!("voo_{}_update_props", stem);
    let dispose_name = format_ident!("voo_{}_dispose", stem);
    let handles_name = format_ident!("VOO_{}_HANDLES", stem.to_uppercase());
    let handle_name = format_ident!("Voo{}Handle", name);
    let update_component = if let Some(update) = metadata.update {
        quote! {
            #update(&existing.root, props)?;
        }
    } else {
        quote! {
            existing.root.remove();
            let view = ::vooya::View::from_host(&existing.host)?;
            let root = #function_name(&view, props)?;
            root.mount(&existing.host)?;
            existing.root = root;
        }
    };
    let generated = quote! {
        #schema

        #[doc(hidden)]
        struct #handle_name {
            host: ::vooya::__private::web_sys::Element,
            root: ::vooya::ViewElement,
        }

        thread_local! {
            static #handles_name: ::std::cell::RefCell<::std::vec::Vec<::core::option::Option<#handle_name>>> = const { ::std::cell::RefCell::new(::std::vec::Vec::new()) };
        }

        #[::vooya::__private::wasm_bindgen::prelude::wasm_bindgen]
        pub fn #mount_name(host: ::vooya::__private::web_sys::Element, props: ::vooya::__private::wasm_bindgen::JsValue) -> ::core::result::Result<u32, ::vooya::__private::wasm_bindgen::JsValue> {
            let view = ::vooya::View::from_host(&host)?;
            let props = <#props_type as ::vooya::FromJs>::from_js(&props)?;
            let root = #function_name(&view, props)?;
            root.mount(&host)?;
            #handles_name.with(|handles| {
                let mut handles = handles.borrow_mut();
                handles.push(::core::option::Option::Some(#handle_name { host, root }));
                ::core::result::Result::Ok((handles.len() - 1) as u32)
            })
        }

        #[::vooya::__private::wasm_bindgen::prelude::wasm_bindgen]
        pub fn #update_name(handle: u32, props: ::vooya::__private::wasm_bindgen::JsValue) -> ::core::result::Result<(), ::vooya::__private::wasm_bindgen::JsValue> {
            #handles_name.with(|handles| {
                let mut handles = handles.borrow_mut();
                let Some(Some(existing)) = handles.get_mut(handle as usize) else {
                    return ::core::result::Result::Err(::vooya::abi_error("invalid component handle"));
                };
                let props = <#props_type as ::vooya::FromJs>::from_js(&props)?;
                #update_component
                ::core::result::Result::Ok(())
            })
        }

        #[::vooya::__private::wasm_bindgen::prelude::wasm_bindgen]
        pub fn #dispose_name(handle: u32) {
            #handles_name.with(|handles| {
                let mut handles = handles.borrow_mut();
                if let Some(slot) = handles.get_mut(handle as usize) {
                    let Some(existing) = slot.take() else { return };
                    existing.root.remove();
                }
            });
        }
    };
    generated.into()
}

fn component_parameters(item: &ItemFn) -> Option<Type> {
    if item.sig.inputs.len() != 2 {
        return None;
    }
    let mut inputs = item.sig.inputs.iter();
    let FnArg::Typed(view) = inputs.next()? else {
        return None;
    };
    let FnArg::Typed(props) = inputs.next()? else {
        return None;
    };
    let Pat::Ident(_) = view.pat.as_ref() else {
        return None;
    };
    let Pat::Ident(_) = props.pat.as_ref() else {
        return None;
    };
    let view_type = type_name(&view.ty);
    if !view_type.contains("View") {
        return None;
    }
    Some((*props.ty).clone())
}

#[proc_macro_attribute]
pub fn store(attribute: TokenStream, input: TokenStream) -> TokenStream {
    let item = parse_macro_input!(input as ItemImpl);
    let name = type_name(&item.self_ty);
    let store_type = item.self_ty.clone();
    let metadata = match schema_metadata(attribute, &name, item.span().file()) {
        Ok(id) => id,
        Err(error) => return error.into_compile_error().into(),
    };
    let action_methods = item
        .items
        .iter()
        .filter_map(|member| match member {
            ImplItem::Fn(method) => vooya_attribute(&method.attrs, "action").map(|attribute| {
                store_action_event(method, attribute).map(|event| (method, event))
            }),
            _ => None,
        })
        .collect::<syn::Result<Vec<_>>>();
    let action_methods = match action_methods {
        Ok(methods) => methods,
        Err(error) => return error.into_compile_error().into(),
    };
    let mut event_names = BTreeSet::new();
    for (method, event) in &action_methods {
        if method.sig.asyncness.is_some() || !method.sig.generics.params.is_empty() {
            return syn::Error::new_spanned(&method.sig, "Store actions must be synchronous and non-generic; return supported owned ABI values")
                .into_compile_error().into();
        }
        if let Some(event) = event {
            if !event_names.insert(event.name.value()) {
                return syn::Error::new_spanned(&event.name, "Store event names must be unique")
                    .into_compile_error()
                    .into();
            }
        }
    }
    let mut expressions = SchemaExpressions::default();
    let actions = action_methods
        .iter()
        .map(|(method, event)| {
            json!({
                "name": method.sig.ident.to_string(),
                "params": expressions.parameters(
                    method.sig.inputs.iter().skip(if event.is_some() { 2 } else { 0 }),
                    AbiDirection::From,
                    Some(&store_type),
                ),
                "result": action_value_type(&method.sig.output).map(|ty| type_name(&ty)),
                "resultAbi": action_value_type(&method.sig.output).map(|ty| expressions.ty(&ty, AbiDirection::To, Some(&store_type))),
                "resultSource": schema_source(method.sig.output.span()),
            })
        })
        .collect::<Vec<_>>();
    let snapshot_method = item.items.iter().find_map(|member| match member {
        ImplItem::Fn(method) if vooya_attribute(&method.attrs, "snapshot").is_some() => {
            Some(method)
        }
        _ => None,
    });
    let snapshot = snapshot_method.map(|method| return_type(&method.sig.output));
    let mut record = json!({
        "version": SCHEMA_VERSION,
        "kind": "store",
        "id": metadata.id,
        "name": type_name(&item.self_ty),
        "group": metadata.group,
        "actions": actions,
        "snapshot": snapshot,
        "snapshotAbi": snapshot_method.and_then(|method| match &method.sig.output {
            syn::ReturnType::Type(_, ty) => Some(expressions.ty(ty, AbiDirection::To, Some(&store_type))),
            syn::ReturnType::Default => None,
        }),
        "snapshotSource": snapshot_method.map(|method| schema_source(method.sig.output.span())),
    });
    let has_events = !event_names.is_empty();
    if has_events {
        record["events"] = Value::Array(
            action_methods.iter().filter_map(|(_, event)| event.as_ref()).map(|event| json!({
                "name": event.name.value(),
                "payload": type_name(event.payload),
                "payloadAbi": expressions.ty(event.payload, AbiDirection::To, Some(&store_type)),
                "payloadSource": schema_source(event.payload.span()),
            })).collect(),
        );
    }
    let schema: proc_macro2::TokenStream =
        emit_typed_schema(item.clone(), record, "store", expressions).into();
    let stem = snake_case_ident(&name);
    let handle_name = format_ident!("Voo{}StoreHandle", sanitize_ident(&name));
    let handles_name = format_ident!("VOO_{}_STORE_HANDLES", stem.to_uppercase());
    let create_name = format_ident!("voo_{}_store_create", stem);
    let snapshot_name = format_ident!("voo_{}_store_snapshot", stem);
    let subscribe_name = format_ident!("voo_{}_store_subscribe", stem);
    let unsubscribe_name = format_ident!("voo_{}_store_unsubscribe", stem);
    let dispose_name = format_ident!("voo_{}_store_dispose", stem);
    let Some(snapshot_method) = snapshot_method else {
        return syn::Error::new_spanned(
            &item.self_ty,
            "#[voo::store] requires one #[voo::snapshot] method",
        )
        .into_compile_error()
        .into();
    };
    let snapshot_type = match &snapshot_method.sig.output {
        syn::ReturnType::Type(_, ty) => ty.clone(),
        syn::ReturnType::Default => {
            return syn::Error::new_spanned(
                &snapshot_method.sig.output,
                "#[voo::snapshot] must return a ToJs + PartialEq snapshot value",
            )
            .into_compile_error()
            .into();
        }
    };
    let snapshot_method_name = &snapshot_method.sig.ident;
    let action_exports = action_methods.iter().map(|(method, event)| {
        let method_name = &method.sig.ident;
        let export_name = format_ident!("voo_{}_store_{}", stem, method_name);
        let mut js_parameters = Vec::new();
        let mut decoded_parameters = Vec::new();
        let mut call_parameters = Vec::new();
        for (index, input) in method.sig.inputs.iter().skip(if event.is_some() { 2 } else { 0 }).filter_map(|input| match input {
            FnArg::Typed(input) => Some(input),
            FnArg::Receiver(_) => None,
        }).enumerate() {
            let parameter_name = match input.pat.as_ref() {
                Pat::Ident(pattern) => pattern.ident.clone(),
                _ => format_ident!("argument_{}", index),
            };
            let js_name = format_ident!("__voo_js_arg_{}", index);
            let ty = &input.ty;
            js_parameters.push(quote! { #js_name: ::vooya::__private::wasm_bindgen::JsValue });
            decoded_parameters.push(quote! {
                let #parameter_name = <#ty as ::vooya::FromJs>::from_js(&#js_name)?;
            });
            call_parameters.push(quote! { #parameter_name });
        }
        let prepare_events = event.as_ref().map(|_| {
            call_parameters.insert(0, quote! { &mut __voo_events });
            quote! { let mut __voo_events = ::vooya::StoreEvents::default(); }
        });
        let deliver_events = event.as_ref().map(|event| {
            let name = &event.name;
            quote! { __voo_events.deliver(&__voo_store, #name); }
        });
        let propagate_error = action_returns_result(&method.sig.output)
            .then(|| quote! { let __voo_result = __voo_result?; });
        let encode = if action_value_type(&method.sig.output).is_some() {
            quote! { ::vooya::ToJs::to_js(&__voo_result) }
        } else {
            quote! { ::core::result::Result::Ok(::vooya::__private::wasm_bindgen::JsValue::UNDEFINED) }
        };
        quote! {
            #[::vooya::__private::wasm_bindgen::prelude::wasm_bindgen]
            pub fn #export_name(handle: u32, #(#js_parameters),*) -> ::core::result::Result<::vooya::__private::wasm_bindgen::JsValue, ::vooya::__private::wasm_bindgen::JsValue> {
                #(#decoded_parameters)*
                let __voo_store = #handles_name.with(|handles| {
                    let handles = handles.borrow();
                    let Some(Some(existing)) = handles.get(handle as usize) else {
                        return ::core::result::Result::Err(::vooya::abi_error("invalid store handle"));
                    };
                    ::core::result::Result::Ok(existing.store.clone())
                })?;
                #prepare_events
                let __voo_result = __voo_store.dispatch(|state| state.#method_name(#(#call_parameters),*));
                #deliver_events
                #propagate_error
                #encode
            }
        }
    });
    let domain_field = has_events.then(|| quote! {
        domain_subscriptions: ::std::cell::RefCell<::std::vec::Vec<::core::option::Option<::vooya::DomainSubscription<#store_type>>>>,
    });
    let domain_init = has_events.then(|| {
        quote! {
            domain_subscriptions: ::std::cell::RefCell::new(::std::vec::Vec::new()),
        }
    });
    let domain_exports = has_events.then(|| store_domain_exports(&stem, &handles_name));
    let generated = quote! {
        #schema

        impl ::vooya::StoreState for #store_type {
            type Snapshot = #snapshot_type;

            fn snapshot(&self) -> Self::Snapshot {
                self.#snapshot_method_name()
            }
        }

        #[doc(hidden)]
        struct #handle_name {
            store: ::vooya::Store<#store_type>,
            subscriptions: ::std::cell::RefCell<::std::vec::Vec<::core::option::Option<::vooya::Subscription<#store_type>>>>,
            #domain_field
        }

        thread_local! {
            static #handles_name: ::std::cell::RefCell<::std::vec::Vec<::core::option::Option<#handle_name>>> = const { ::std::cell::RefCell::new(::std::vec::Vec::new()) };
        }

        #[::vooya::__private::wasm_bindgen::prelude::wasm_bindgen]
        pub fn #create_name() -> ::core::result::Result<u32, ::vooya::__private::wasm_bindgen::JsValue> {
            #handles_name.with(|handles| {
                let mut handles = handles.borrow_mut();
                handles.push(::core::option::Option::Some(#handle_name {
                    store: ::vooya::Store::new(<#store_type as ::core::default::Default>::default()),
                    subscriptions: ::std::cell::RefCell::new(::std::vec::Vec::new()),
                    #domain_init
                }));
                ::core::result::Result::Ok((handles.len() - 1) as u32)
            })
        }

        #[::vooya::__private::wasm_bindgen::prelude::wasm_bindgen]
        pub fn #snapshot_name(handle: u32) -> ::core::result::Result<::vooya::__private::wasm_bindgen::JsValue, ::vooya::__private::wasm_bindgen::JsValue> {
            #handles_name.with(|handles| {
                let handles = handles.borrow();
                let Some(Some(existing)) = handles.get(handle as usize) else {
                    return ::core::result::Result::Err(::vooya::abi_error("invalid store handle"));
                };
                let _ = &existing.store;
                existing.store.snapshot_js()
            })
        }

        #[::vooya::__private::wasm_bindgen::prelude::wasm_bindgen]
        pub fn #subscribe_name(handle: u32, listener: ::vooya::__private::js_sys::Function) -> ::core::result::Result<u32, ::vooya::__private::wasm_bindgen::JsValue> {
            #handles_name.with(|handles| {
                let handles = handles.borrow();
                let Some(Some(existing)) = handles.get(handle as usize) else {
                    return ::core::result::Result::Err(::vooya::abi_error("invalid store handle"));
                };
                let subscription = existing.store.subscribe(move || {
                    let _ = listener.call0(&::vooya::__private::wasm_bindgen::JsValue::UNDEFINED);
                });
                let mut subscriptions = existing.subscriptions.borrow_mut();
                subscriptions.push(::core::option::Option::Some(subscription));
                ::core::result::Result::Ok((subscriptions.len() - 1) as u32)
            })
        }

        #[::vooya::__private::wasm_bindgen::prelude::wasm_bindgen]
        pub fn #unsubscribe_name(handle: u32, subscription: u32) {
            #handles_name.with(|handles| {
                let handles = handles.borrow();
                if let Some(Some(existing)) = handles.get(handle as usize) {
                    if let Some(Some(mut subscription)) = existing.subscriptions.borrow_mut().get_mut(subscription as usize).map(|slot| slot.take()) {
                        subscription.unsubscribe();
                    }
                }
            });
        }

        #[::vooya::__private::wasm_bindgen::prelude::wasm_bindgen]
        pub fn #dispose_name(handle: u32) {
            #handles_name.with(|handles| {
                let mut handles = handles.borrow_mut();
                let Some(Some(existing)) = handles.get_mut(handle as usize) else { return; };
                existing.store.dispose();
                existing.subscriptions.borrow_mut().clear();
                handles[handle as usize] = ::core::option::Option::None;
            });
        }

        #(#action_exports)*
        #domain_exports
    };
    generated.into()
}

struct StoreActionEvent<'a> {
    name: LitStr,
    payload: &'a Type,
}

fn store_action_event<'a>(
    method: &'a syn::ImplItemFn,
    attribute: &Attribute,
) -> syn::Result<Option<StoreActionEvent<'a>>> {
    if matches!(attribute.meta, syn::Meta::Path(_)) {
        return Ok(None);
    }
    let mut name: Option<LitStr> = None;
    attribute.parse_nested_meta(|option| {
        if !option.path.is_ident("event") {
            return Err(option.error("expected `event = \"name\"`"));
        }
        if name.is_some() {
            return Err(option.error("duplicate Store action event"));
        }
        name = Some(option.value()?.parse()?);
        Ok(())
    })?;
    let Some(name) = name else { return Ok(None) };
    let name_value = name.value();
    let mut characters = name_value.chars();
    if !characters
        .next()
        .is_some_and(|first| first.is_ascii_lowercase())
        || !characters.all(|character| character.is_ascii_alphanumeric())
    {
        return Err(syn::Error::new_spanned(
            &name,
            "Store event name must be lowerCamelCase using ASCII letters and digits",
        ));
    }
    let expected_parameter =
        "Store event action needs `&mut StoreEvents<Payload>` as its first parameter after self";
    let Some(FnArg::Typed(parameter)) = method.sig.inputs.iter().nth(1) else {
        return Err(syn::Error::new_spanned(&method.sig, expected_parameter));
    };
    let payload = store_event_payload(&parameter.ty)
        .filter(|_| method.sig.receiver().is_some())
        .ok_or_else(|| syn::Error::new_spanned(&parameter.ty, expected_parameter))?;
    if matches!(payload, Type::Reference(_)) {
        return Err(syn::Error::new_spanned(
            payload,
            "Store events require an owned ABI payload",
        ));
    }
    Ok(Some(StoreActionEvent { name, payload }))
}

fn store_event_payload(ty: &Type) -> Option<&Type> {
    let Type::Reference(reference) = ty else {
        return None;
    };
    reference.mutability?;
    let Type::Path(path) = reference.elem.as_ref() else {
        return None;
    };
    let segment = path.path.segments.last()?;
    let syn::PathArguments::AngleBracketed(arguments) = &segment.arguments else {
        return None;
    };
    if segment.ident == "StoreEvents" && arguments.args.len() == 1 {
        if let Some(syn::GenericArgument::Type(payload)) = arguments.args.first() {
            return Some(payload);
        }
    }
    None
}

fn store_domain_exports(stem: &str, handles_name: &syn::Ident) -> proc_macro2::TokenStream {
    let subscribe_name = format_ident!("voo_{}_domain_subscribe", stem);
    let unsubscribe_name = format_ident!("voo_{}_domain_unsubscribe", stem);
    quote! {
        #[::vooya::__private::wasm_bindgen::prelude::wasm_bindgen]
        pub fn #subscribe_name(handle: u32, listener: ::vooya::__private::js_sys::Function) -> ::core::result::Result<u32, ::vooya::__private::wasm_bindgen::JsValue> {
            #handles_name.with(|handles| {
                let handles = handles.borrow();
                let Some(Some(existing)) = handles.get(handle as usize) else {
                    return ::core::result::Result::Err(::vooya::abi_error("invalid store handle"));
                };
                let subscription = existing.store.subscribe_domain(move |name, payload| {
                    let _ = listener.call2(
                        &::vooya::__private::wasm_bindgen::JsValue::UNDEFINED,
                        &::vooya::__private::wasm_bindgen::JsValue::from_str(name),
                        &payload,
                    );
                });
                let mut subscriptions = existing.domain_subscriptions.borrow_mut();
                subscriptions.push(::core::option::Option::Some(subscription));
                ::core::result::Result::Ok((subscriptions.len() - 1) as u32)
            })
        }

        #[::vooya::__private::wasm_bindgen::prelude::wasm_bindgen]
        pub fn #unsubscribe_name(handle: u32, subscription: u32) {
            #handles_name.with(|handles| {
                let handles = handles.borrow();
                if let Some(Some(existing)) = handles.get(handle as usize) {
                    let mut subscriptions = existing.domain_subscriptions.borrow_mut();
                    if let Some(slot) = subscriptions.get_mut(subscription as usize) {
                        slot.take();
                    }
                }
            });
        }
    }
}

/// Marks a method for inclusion in its enclosing `#[voo::store]` schema.
/// A named event injects a first `&mut StoreEvents<Payload>` parameter.
#[proc_macro_attribute]
pub fn action(_attribute: TokenStream, input: TokenStream) -> TokenStream {
    input
}

/// Marks a method as the snapshot producer in its enclosing `#[voo::store]`.
#[proc_macro_attribute]
pub fn snapshot(_attribute: TokenStream, input: TokenStream) -> TokenStream {
    input
}

/// Declares a stylesheet owned by a Rust-file component. The component macro
/// consumes the metadata; this attribute itself intentionally leaves the item
/// unchanged for Rust compilation.
#[proc_macro_attribute]
pub fn style(_attribute: TokenStream, input: TokenStream) -> TokenStream {
    let args = parse_macro_input!(_attribute as StyleArgs);
    let marker = format!("__voo_style:{}:{}", args.path.value(), args.scoped);
    let input: proc_macro2::TokenStream = input.into();
    quote! { #[doc = #marker] #input }.into()
}

struct StyleArgs {
    path: LitStr,
    scoped: bool,
}

impl Parse for StyleArgs {
    fn parse(input: ParseStream<'_>) -> syn::Result<Self> {
        let path = input.parse::<LitStr>()?;
        let scoped = if input.peek(Token![,]) {
            input.parse::<Token![,]>()?;
            let marker: syn::Ident = input.parse()?;
            if marker != "scoped" {
                return Err(syn::Error::new_spanned(marker, "expected `scoped`"));
            }
            true
        } else {
            false
        };
        if !input.is_empty() {
            return Err(input.error("unexpected tokens in `voo::style`"));
        }
        Ok(Self { path, scoped })
    }
}

fn component_styles(attrs: &[Attribute]) -> syn::Result<Vec<Value>> {
    attrs
        .iter()
        .filter_map(|attribute| {
            let attribute_name = attribute
                .path()
                .segments
                .last()
                .map(|segment| segment.ident.to_string());
            if attribute_name.as_deref() == Some("style") {
                return Some(
                    attribute
                        .parse_args::<StyleArgs>()
                        .map(|args| json!({ "path": args.path.value(), "scoped": args.scoped })),
                );
            }
            if !attribute.path().is_ident("doc") {
                return None;
            }
            let text =
                attribute
                    .meta
                    .require_name_value()
                    .ok()
                    .and_then(|meta| match &meta.value {
                        Expr::Lit(expression) => match &expression.lit {
                            Lit::Str(value) => Some(value.value()),
                            _ => None,
                        },
                        _ => None,
                    })?;
            let marker = text.strip_prefix("__voo_style:")?;
            let (path, scoped) = marker.rsplit_once(':')?;
            Some(Ok(json!({ "path": path, "scoped": scoped == "true" })))
        })
        .collect()
}

/// Builds the initial DOM-only RSX tree. The first argument is a `View` and
/// the remaining input is a deliberately small XML-like tree.
#[proc_macro]
pub fn rsx(input: TokenStream) -> TokenStream {
    let input = parse_macro_input!(input as RsxInput);
    expand_rsx_node(&input.root, &input.view).into()
}

struct RsxInput {
    view: Expr,
    root: RsxNode,
}

#[derive(Clone)]
struct RsxNode {
    tag: syn::Ident,
    attributes: Vec<(String, RsxAttributeValue)>,
    children: Vec<RsxChild>,
}

#[derive(Clone)]
enum RsxAttributeValue {
    Literal(syn::LitStr),
    Expression(Expr),
}

#[derive(Clone)]
enum RsxChild {
    Node(RsxNode),
    Text(syn::LitStr),
    Expression(Expr),
    For(RsxFor),
    If(RsxIf),
}

#[derive(Clone)]
struct RsxFor {
    item: syn::Ident,
    items: Expr,
    body: RsxNode,
}

#[derive(Clone)]
struct RsxIf {
    condition: Expr,
    then_body: RsxNode,
    else_body: Option<RsxNode>,
}

impl Parse for RsxInput {
    fn parse(input: ParseStream<'_>) -> syn::Result<Self> {
        let view = input.parse()?;
        input.parse::<Token![,]>()?;
        Ok(Self {
            view,
            root: input.parse()?,
        })
    }
}

impl Parse for RsxNode {
    fn parse(input: ParseStream<'_>) -> syn::Result<Self> {
        input.parse::<Token![<]>()?;
        let tag: syn::Ident = input.parse()?;
        let mut attributes = Vec::new();
        while !input.peek(Token![>]) {
            let first: syn::Ident = input.parse()?;
            let mut name = first.to_string();
            while input.peek(Token![-]) {
                input.parse::<Token![-]>()?;
                let segment: syn::Ident = input.parse()?;
                name.push('-');
                name.push_str(&segment.to_string());
            }
            input.parse::<Token![=]>()?;
            let value = if input.peek(syn::LitStr) {
                RsxAttributeValue::Literal(input.parse()?)
            } else if input.peek(syn::token::Brace) {
                let content;
                braced!(content in input);
                RsxAttributeValue::Expression(content.parse()?)
            } else {
                return Err(
                    input.error("expected a string literal or braced RSX attribute expression")
                );
            };
            attributes.push((name, value));
        }
        input.parse::<Token![>]>()?;
        let mut children = Vec::new();
        while !is_closing_tag(input)? {
            if input.peek(Token![<]) {
                children.push(RsxChild::Node(input.parse()?));
            } else if input.peek(Token![for]) {
                children.push(RsxChild::For(input.parse()?));
            } else if input.peek(Token![if]) {
                children.push(RsxChild::If(input.parse()?));
            } else if input.peek(syn::LitStr) {
                children.push(RsxChild::Text(input.parse()?));
            } else if input.peek(syn::token::Brace) {
                let content;
                braced!(content in input);
                children.push(RsxChild::Expression(content.parse()?));
            } else {
                return Err(input.error("expected an RSX child or closing tag"));
            }
        }
        input.parse::<Token![<]>()?;
        input.parse::<Token![/]>()?;
        let closing: syn::Ident = input.parse()?;
        if closing != tag {
            return Err(syn::Error::new_spanned(
                closing,
                "RSX closing tag does not match opening tag",
            ));
        }
        input.parse::<Token![>]>()?;
        Ok(Self {
            tag,
            attributes,
            children,
        })
    }
}

impl Parse for RsxFor {
    fn parse(input: ParseStream<'_>) -> syn::Result<Self> {
        input.parse::<Token![for]>()?;
        let item: syn::Ident = input.parse()?;
        input.parse::<Token![in]>()?;
        let items: Expr = input.parse()?;
        let content;
        braced!(content in input);
        let body: RsxNode = content.parse()?;
        if !content.is_empty() {
            return Err(content.error("keyed RSX loops currently accept one root node"));
        }
        Ok(Self { item, items, body })
    }
}

impl Parse for RsxIf {
    fn parse(input: ParseStream<'_>) -> syn::Result<Self> {
        input.parse::<Token![if]>()?;
        let condition: Expr = input.parse()?;
        let content;
        braced!(content in input);
        let then_body: RsxNode = content.parse()?;
        if !content.is_empty() {
            return Err(content.error("conditional RSX branches currently accept one root node"));
        }
        let else_body = if input.peek(Token![else]) {
            input.parse::<Token![else]>()?;
            let content;
            braced!(content in input);
            let body: RsxNode = content.parse()?;
            if !content.is_empty() {
                return Err(
                    content.error("conditional RSX branches currently accept one root node")
                );
            }
            Some(body)
        } else {
            None
        };
        Ok(Self {
            condition,
            then_body,
            else_body,
        })
    }
}

fn is_closing_tag(input: ParseStream<'_>) -> syn::Result<bool> {
    if !input.peek(Token![<]) {
        return Ok(false);
    }
    let fork = input.fork();
    fork.parse::<Token![<]>()?;
    Ok(fork.peek(Token![/]))
}

fn expand_rsx_node(node: &RsxNode, view: &Expr) -> proc_macro2::TokenStream {
    let tag = node.tag.to_string();
    let attributes = node.attributes.iter().map(|(name, value)| {
        if let Some(event_name) = name.strip_prefix("on-") {
            let RsxAttributeValue::Expression(expression) = value else {
                return quote! { compile_error!("RSX on-* event attributes require a braced closure expression"); };
            };
            return quote! { __voo_element.on_owned(#event_name, #expression)?; };
        }
        match value {
            RsxAttributeValue::Literal(value) => quote! { __voo_element = __voo_element.attribute(#name, #value)?; },
            RsxAttributeValue::Expression(expression) => {
                if let Expr::MethodCall(call) = expression {
                    if call.method == "get" && call.args.is_empty() {
                        let receiver = &call.receiver;
                        quote! { __voo_element.bind_attribute(#name, &(#receiver))?; }
                    } else {
                        quote! { __voo_element = __voo_element.attribute(#name, &::std::format!("{}", #expression))?; }
                    }
                } else {
                    quote! { __voo_element = __voo_element.attribute(#name, &::std::format!("{}", #expression))?; }
                }
            }
        }
    });
    let children = node.children.iter().map(|child| match child {
        RsxChild::Node(child) => {
            let child = expand_rsx_node(child, view);
            quote! { let __voo_child = #child?; __voo_element.append(&__voo_child)?; }
        }
        RsxChild::Text(value) => quote! { __voo_element = __voo_element.text(#value); },
        RsxChild::Expression(expression) => {
            if let Expr::MethodCall(call) = expression {
                if call.method == "get" && call.args.is_empty() {
                    let receiver = &call.receiver;
                    quote! { __voo_element.bind_text(&(#receiver)); }
                } else {
                    quote! { __voo_element = __voo_element.text(&::std::format!("{}", #expression)); }
                }
            } else {
                quote! { __voo_element = __voo_element.text(&::std::format!("{}", #expression)); }
            }
        }
        RsxChild::For(loop_node) => expand_rsx_for(loop_node, view),
        RsxChild::If(branch) => expand_rsx_if(branch, view),
    });
    quote! {{
        let mut __voo_element = (#view).element(#tag)?;
        #(#attributes)*
        #(#children)*
        ::core::result::Result::<_, ::vooya::__private::wasm_bindgen::JsValue>::Ok(__voo_element)
    }}
}

fn expand_rsx_if(branch: &RsxIf, view: &Expr) -> proc_macro2::TokenStream {
    let condition = &branch.condition;
    let branch_view: Expr = syn::parse_quote! { __voo_branch_view };
    let then_body = expand_rsx_node(&branch.then_body, &branch_view);
    let else_body = branch
        .else_body
        .as_ref()
        .map(|body| expand_rsx_node(body, &branch_view));
    let render = if let Some(else_body) = else_body {
        quote! {
            if __voo_branch_condition {
                Ok(Some(#then_body?))
            } else {
                Ok(Some(#else_body?))
            }
        }
    } else {
        quote! {
            if __voo_branch_condition {
                Ok(Some(#then_body?))
            } else {
                Ok(None)
            }
        }
    };
    quote! {
        {
            let __voo_branch_anchor = (#view).anchor();
            __voo_element.append_anchor(&__voo_branch_anchor)?;
            let __voo_branch = ::std::rc::Rc::new(::std::cell::RefCell::new(
                ::vooya::ConditionalBranch::new(__voo_branch_anchor.clone()),
            ));
            let __voo_branch_for_effect = __voo_branch.clone();
            let __voo_branch_view = (#view).clone();
            let __voo_branch_effect = ::vooya::tracked_effect(move || {
                let __voo_branch_condition = (#condition);
                let _ = __voo_branch_for_effect.borrow_mut().update(
                    __voo_branch_condition,
                    || { #render },
                );
            });
            __voo_element.defer_cleanup(move || {
                let _ = __voo_branch.borrow_mut().clear();
                drop(__voo_branch_effect);
            });
        }
    }
}

fn expand_rsx_for(loop_node: &RsxFor, view: &Expr) -> proc_macro2::TokenStream {
    let item = &loop_node.item;
    let items = &loop_node.items;
    let Some((_, RsxAttributeValue::Expression(key))) = loop_node
        .body
        .attributes
        .iter()
        .find(|(name, _)| name == "key")
    else {
        return quote! { compile_error!("keyed RSX loops require a `key={...}` attribute"); };
    };
    let mut body = loop_node.body.clone();
    body.attributes.retain(|(name, _)| name != "key");
    let body_view: Expr = syn::parse_quote! { __voo_loop_view };
    let body = expand_rsx_node(&body, &body_view);
    quote! {
        {
            let __voo_loop_parent = __voo_element.clone();
            let __voo_loop_parent_for_effect = __voo_loop_parent.clone();
            let __voo_loop_view = (#view).clone();
            let __voo_loop_children = ::std::rc::Rc::new(
                ::std::cell::RefCell::new(::vooya::KeyedChildren::default()),
            );
            let __voo_loop_children_for_effect = __voo_loop_children.clone();
            let __voo_loop_effect = ::vooya::tracked_effect(move || {
                let __voo_loop_items = (#items);
                let _ = __voo_loop_children_for_effect.borrow_mut().reconcile_with(
                    &__voo_loop_parent_for_effect,
                    &__voo_loop_items,
                    |#item| #key,
                    |#item| #body,
                );
            });
            let __voo_loop_parent_for_cleanup = __voo_loop_parent.clone();
            __voo_element.defer_cleanup(move || {
                let _ = __voo_loop_children
                    .borrow_mut()
                    .clear(&__voo_loop_parent_for_cleanup);
                drop(__voo_loop_effect);
            });
        }
    }
}

#[proc_macro_derive(FromJs)]
pub fn derive_from_js(input: TokenStream) -> TokenStream {
    derive_abi(parse_macro_input!(input as DeriveInput), AbiDirection::From)
}

#[proc_macro_derive(ToJs)]
pub fn derive_to_js(input: TokenStream) -> TokenStream {
    derive_abi(parse_macro_input!(input as DeriveInput), AbiDirection::To)
}

#[derive(Clone, Copy)]
enum AbiDirection {
    From,
    To,
}

fn derive_abi(input: DeriveInput, direction: AbiDirection) -> TokenStream {
    if !input.generics.params.is_empty() {
        return syn::Error::new_spanned(
            input.generics,
            "generic public ABI is not supported in v1",
        )
        .into_compile_error()
        .into();
    }
    let mut expressions = SchemaExpressions::default();
    let schema = abi_type_schema(&input, &direction, input.span().file(), &mut expressions);
    let name = input.ident;
    let generated = match (input.data, direction) {
        (Data::Struct(data), AbiDirection::From) => derive_struct_from(&name, data.fields),
        (Data::Struct(data), AbiDirection::To) => derive_struct_to(&name, data.fields),
        (Data::Enum(data), AbiDirection::From) => {
            derive_enum_from(&name, data.variants.into_iter().collect())
        }
        (Data::Enum(data), AbiDirection::To) => {
            derive_enum_to(&name, data.variants.into_iter().collect())
        }
        (Data::Union(data), _) => Err(syn::Error::new_spanned(
            data.union_token,
            "unions are not a public ABI type",
        )),
    };
    match generated {
        Ok(generated) => emit_typed_schema(
            generated,
            schema,
            match direction {
                AbiDirection::From => "type_from",
                AbiDirection::To => "type_to",
            },
            expressions,
        ),
        Err(error) => error.into_compile_error().into(),
    }
}

// Additive schema-v1 metadata: never invent a line when the compiler has none.
fn schema_source(span: proc_macro2::Span) -> Value {
    let start = span.start();
    let mut source = json!({ "file": span.file() });
    if start.line > 0 {
        source["line"] = json!(start.line);
        source["column"] = json!(start.column + 1);
    }
    source
}

fn abi_type_schema(
    input: &DeriveInput,
    direction: &AbiDirection,
    group: String,
    expressions: &mut SchemaExpressions,
) -> Value {
    let ident = &input.ident;
    let self_type: Type = syn::parse_quote!(#ident);
    let abi_direction = *direction;
    let direction = match direction {
        AbiDirection::From => "from",
        AbiDirection::To => "to",
    };
    let name = input.ident.to_string();
    let shape = match &input.data {
        Data::Struct(data) => json!({
            "kind": "struct",
            "fields": match &data.fields {
                Fields::Named(fields) => fields.named.iter().map(|field| json!({
                    "name": field.ident.as_ref().expect("named field").to_string(),
                    "type": type_name(&field.ty),
                    "source": schema_source(field.ty.span()),
                    "abi": expressions.ty(&field.ty, abi_direction, Some(&self_type)),
                })).collect::<Vec<_>>(),
                _ => Vec::new(),
            },
        }),
        Data::Enum(data) => json!({
            "kind": "enum",
            "variants": data.variants.iter().map(|variant| variant.ident.to_string()).collect::<Vec<_>>(),
        }),
        Data::Union(_) => json!({ "kind": "union" }),
    };
    json!({
        "version": SCHEMA_VERSION,
        "kind": "type",
        "id": expressions.part(quote!(::vooya::schema::Part::String(concat!(module_path!(), "::", stringify!(#ident), ":", #direction)))),
        "identity": expressions.part(quote!(::vooya::schema::Part::String(concat!(module_path!(), "::", stringify!(#ident))))),
        "name": name,
        "group": group,
        "direction": direction,
        "shape": shape,
    })
}

fn derive_struct_from(name: &syn::Ident, fields: Fields) -> syn::Result<proc_macro2::TokenStream> {
    let Fields::Named(fields) = fields else {
        return Err(syn::Error::new_spanned(
            fields,
            "FromJs supports named structs; use a Rust tuple for positional data",
        ));
    };
    let values = fields.named.iter().map(|field| {
        let ident = field.ident.as_ref().expect("named field");
        let ty = &field.ty;
        let key = ident.to_string();
        quote! { #ident: <#ty as ::vooya::FromJs>::from_js(&::vooya::__private::js_sys::Reflect::get(value, &::vooya::__private::wasm_bindgen::JsValue::from_str(#key)).map_err(|_| ::vooya::abi_error(concat!("could not read field ", #key)))?)? }
    });
    Ok(quote! {
        impl ::vooya::FromJs for #name {
            const __VOO_SCHEMA: ::vooya::schema::AbiType = ::vooya::schema::AbiType::Named {
                identity: concat!(module_path!(), "::", stringify!(#name)), direction: "from",
            };
            fn from_js(value: &::vooya::__private::wasm_bindgen::JsValue) -> Result<Self, ::vooya::__private::wasm_bindgen::JsValue> {
                if !value.is_object() || value.is_null() || ::vooya::__private::js_sys::Array::is_array(value) { return Err(::vooya::abi_error("expected object")); }
                Ok(Self { #(#values,)* })
            }
        }
    })
}

fn derive_struct_to(name: &syn::Ident, fields: Fields) -> syn::Result<proc_macro2::TokenStream> {
    let Fields::Named(fields) = fields else {
        return Err(syn::Error::new_spanned(
            fields,
            "ToJs supports named structs; use a Rust tuple for positional data",
        ));
    };
    let values = fields.named.iter().map(|field| {
        let ident = field.ident.as_ref().expect("named field");
        let key = ident.to_string();
        quote! { ::vooya::__private::js_sys::Reflect::set(&object, &::vooya::__private::wasm_bindgen::JsValue::from_str(#key), &::vooya::ToJs::to_js(&self.#ident)?).map_err(|_| ::vooya::abi_error(concat!("could not write field ", #key)))?; }
    });
    Ok(quote! {
        impl ::vooya::ToJs for #name {
            const __VOO_SCHEMA: ::vooya::schema::AbiType = ::vooya::schema::AbiType::Named {
                identity: concat!(module_path!(), "::", stringify!(#name)), direction: "to",
            };
            fn to_js(&self) -> Result<::vooya::__private::wasm_bindgen::JsValue, ::vooya::__private::wasm_bindgen::JsValue> {
                let object = ::vooya::__private::js_sys::Object::new();
                #(#values)*
                Ok(object.into())
            }
        }
    })
}

fn derive_enum_from(
    name: &syn::Ident,
    variants: Vec<syn::Variant>,
) -> syn::Result<proc_macro2::TokenStream> {
    let arms = variants
        .iter()
        .map(|variant| {
            if !matches!(variant.fields, Fields::Unit) {
                return Err(syn::Error::new_spanned(
                    &variant.fields,
                    "enum ABI v1 supports unit variants; use a named struct payload",
                ));
            }
            let variant_name = &variant.ident;
            let tag = variant_name.to_string();
            Ok(quote! { #tag => Ok(Self::#variant_name), })
        })
        .collect::<syn::Result<Vec<_>>>()?;
    Ok(quote! {
        impl ::vooya::FromJs for #name {
            const __VOO_SCHEMA: ::vooya::schema::AbiType = ::vooya::schema::AbiType::Named {
                identity: concat!(module_path!(), "::", stringify!(#name)), direction: "from",
            };
            fn from_js(value: &::vooya::__private::wasm_bindgen::JsValue) -> Result<Self, ::vooya::__private::wasm_bindgen::JsValue> {
                let tag = ::vooya::__private::js_sys::Reflect::get(value, &::vooya::__private::wasm_bindgen::JsValue::from_str("type")).map_err(|_| ::vooya::abi_error("could not read enum tag"))?.as_string().ok_or_else(|| ::vooya::abi_error("expected enum tag"))?;
                match tag.as_str() { #(#arms)* _ => Err(::vooya::abi_error("unknown enum tag")) }
            }
        }
    })
}

fn derive_enum_to(
    name: &syn::Ident,
    variants: Vec<syn::Variant>,
) -> syn::Result<proc_macro2::TokenStream> {
    let arms = variants
        .iter()
        .map(|variant| {
            if !matches!(variant.fields, Fields::Unit) {
                return Err(syn::Error::new_spanned(
                    &variant.fields,
                    "enum ABI v1 supports unit variants; use a named struct payload",
                ));
            }
            let variant_name = &variant.ident;
            let tag = variant_name.to_string();
            Ok(quote! { Self::#variant_name => #tag, })
        })
        .collect::<syn::Result<Vec<_>>>()?;
    Ok(quote! {
        impl ::vooya::ToJs for #name {
            const __VOO_SCHEMA: ::vooya::schema::AbiType = ::vooya::schema::AbiType::Named {
                identity: concat!(module_path!(), "::", stringify!(#name)), direction: "to",
            };
            fn to_js(&self) -> Result<::vooya::__private::wasm_bindgen::JsValue, ::vooya::__private::wasm_bindgen::JsValue> {
                let object = ::vooya::__private::js_sys::Object::new();
                let tag = match self { #(#arms)* };
                ::vooya::__private::js_sys::Reflect::set(&object, &::vooya::__private::wasm_bindgen::JsValue::from_str("type"), &::vooya::__private::wasm_bindgen::JsValue::from_str(tag)).map_err(|_| ::vooya::abi_error("could not write enum tag"))?;
                Ok(object.into())
            }
        }
    })
}

#[derive(Default)]
struct SchemaExpressions(Vec<proc_macro2::TokenStream>);
impl SchemaExpressions {
    fn part(&mut self, expression: proc_macro2::TokenStream) -> Value {
        let index = self.0.len();
        self.0.push(expression);
        json!({ "$vooyaExpression": index })
    }
    fn ty(&mut self, ty: &Type, direction: AbiDirection, self_type: Option<&Type>) -> Value {
        use syn::fold::Fold;
        struct ResolveSelf<'a>(Option<&'a Type>);
        impl Fold for ResolveSelf<'_> {
            fn fold_type(&mut self, ty: Type) -> Type {
                if let Type::Path(path) = &ty {
                    if path.path.is_ident("Self") {
                        if let Some(concrete) = self.0 {
                            return concrete.clone();
                        }
                    }
                }
                syn::fold::fold_type(self, ty)
            }
        }
        let ty = ResolveSelf(self_type).fold_type(ty.clone());
        let conversion = match direction {
            AbiDirection::From => quote!(::vooya::FromJs),
            AbiDirection::To => quote!(::vooya::ToJs),
        };
        self.part(quote!(::vooya::schema::Part::Type(<#ty as #conversion>::__VOO_SCHEMA)))
    }
    fn parameters<'a>(
        &mut self,
        inputs: impl IntoIterator<Item = &'a FnArg>,
        direction: AbiDirection,
        self_type: Option<&Type>,
    ) -> Vec<Value> {
        inputs
            .into_iter()
            .filter_map(|argument| match argument {
                FnArg::Typed(argument) => match argument.pat.as_ref() {
                    Pat::Ident(ident) => Some(json!({
                        "name": ident.ident.to_string(), "type": type_name(&argument.ty),
                        "source": schema_source(argument.ty.span()),
                        "abi": self.ty(&argument.ty, direction, self_type),
                    })),
                    _ => None,
                },
                _ => None,
            })
            .collect()
    }
}

fn emit_schema<T: quote::ToTokens>(item: T, record: Value, role: &str) -> TokenStream {
    emit_typed_schema(item, record, role, SchemaExpressions::default())
}

fn emit_typed_schema<T: quote::ToTokens>(
    item: T,
    record: Value,
    _role: &str,
    expressions: SchemaExpressions,
) -> TokenStream {
    fn append(
        value: &Value,
        expressions: &SchemaExpressions,
        parts: &mut Vec<proc_macro2::TokenStream>,
    ) {
        let mut text = |text: &str| {
            parts.push(quote!(::vooya::schema::Part::Json(#text)));
        };
        match value {
            Value::Object(map) if map.len() == 1 && map.contains_key("$vooyaExpression") => {
                parts.push(
                    expressions.0[map["$vooyaExpression"]
                        .as_u64()
                        .expect("schema expression index")
                        as usize]
                        .clone(),
                );
            }
            Value::Object(map) => {
                text("{");
                for (index, (key, value)) in map.iter().enumerate() {
                    if index > 0 {
                        parts.push(quote!(::vooya::schema::Part::Json(",")));
                    }
                    let prefix = format!("{}:", serde_json::to_string(key).expect("schema key"));
                    parts.push(quote!(::vooya::schema::Part::Json(#prefix)));
                    append(value, expressions, parts);
                }
                parts.push(quote!(::vooya::schema::Part::Json("}")));
            }
            Value::Array(items) => {
                text("[");
                for (index, value) in items.iter().enumerate() {
                    if index > 0 {
                        parts.push(quote!(::vooya::schema::Part::Json(",")));
                    }
                    append(value, expressions, parts);
                }
                parts.push(quote!(::vooya::schema::Part::Json("]")));
            }
            _ => text(&serde_json::to_string(value).expect("schema JSON")),
        }
    }
    let mut parts = Vec::new();
    append(&record, &expressions, &mut parts);
    quote! {
        #item
        const _: () = {
            const PARTS: &[::vooya::schema::Part] = &[#(#parts),*];
            #[used]
            #[cfg_attr(target_arch = "wasm32", unsafe(link_section = "__voo_schema"))]
            static SCHEMA: [u8; ::vooya::schema::encoded_len(PARTS)] = ::vooya::schema::encode(PARTS);
        };
    }.into()
}

fn parameters(inputs: &syn::punctuated::Punctuated<FnArg, syn::token::Comma>) -> Vec<Value> {
    inputs
        .iter()
        .filter_map(|argument| match argument {
            FnArg::Typed(argument) => match argument.pat.as_ref() {
                Pat::Ident(ident) => Some(json!({
                    "name": ident.ident.to_string(),
                    "type": type_name(&argument.ty),
                })),
                _ => None,
            },
            FnArg::Receiver(_) => None,
        })
        .collect()
}

// Only recognize the documented standard Result spellings. A qualified domain
// type can also be named Result without implementing Rust's fallible contract.
fn action_returns_result(output: &syn::ReturnType) -> bool {
    let syn::ReturnType::Type(_, ty) = output else {
        return false;
    };
    let Type::Path(path) = ty.as_ref() else {
        return false;
    };
    if path.qself.is_some() {
        return false;
    }
    let segments = &path.path.segments;
    if !segments
        .last()
        .is_some_and(|segment| matches!(segment.arguments, syn::PathArguments::AngleBracketed(_)))
    {
        return false;
    }
    match segments.len() {
        1 => path.path.leading_colon.is_none() && segments[0].ident == "Result",
        3 => {
            (segments[0].ident == "std" || segments[0].ident == "core")
                && segments[1].ident == "result"
                && segments[2].ident == "Result"
        }
        _ => false,
    }
}

// Unit actions keep their existing undefined result. Standard Result<T, E>
// exports T and continues to propagate E through wasm-bindgen's error boundary.
fn action_value_type(output: &syn::ReturnType) -> Option<Type> {
    let syn::ReturnType::Type(_, ty) = output else {
        return None;
    };
    let mut value = ty.as_ref();
    if action_returns_result(output) {
        if let Type::Path(path) = value {
            if let syn::PathArguments::AngleBracketed(args) = &path.path.segments.last()?.arguments
            {
                if let Some(syn::GenericArgument::Type(success)) = args.args.first() {
                    value = success;
                }
            }
        }
    }
    if matches!(value, Type::Tuple(tuple) if tuple.elems.is_empty()) {
        None
    } else {
        Some(value.clone())
    }
}

fn return_type(output: &syn::ReturnType) -> String {
    match output {
        syn::ReturnType::Default => "()".to_owned(),
        syn::ReturnType::Type(_, ty) => type_name(ty),
    }
}

fn type_name(ty: &Type) -> String {
    quote!(#ty).to_string().replace(' ', "")
}

fn vooya_attribute<'a>(attributes: &'a [Attribute], expected: &str) -> Option<&'a Attribute> {
    attributes.iter().find(|attribute| {
        let segments = &attribute.path().segments;
        segments.len() == 2 && segments[0].ident == "voo" && segments[1].ident == expected
    })
}

fn sanitize_ident(value: &str) -> String {
    value
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() {
                character
            } else {
                '_'
            }
        })
        .collect()
}

fn snake_case_ident(value: &str) -> String {
    let mut output = String::new();
    for (index, character) in value.chars().enumerate() {
        if character.is_ascii_uppercase() {
            if index > 0 {
                output.push('_');
            }
            output.push(character.to_ascii_lowercase());
        } else if character.is_ascii_alphanumeric() || character == '_' {
            output.push(character);
        } else {
            output.push('_');
        }
    }
    if output.is_empty() {
        "store".to_owned()
    } else {
        output
    }
}

struct SchemaMetadata {
    id: String,
    group: Option<String>,
}

struct ComponentMetadata {
    id: String,
    group: Option<String>,
    update: Option<syn::Path>,
}

fn component_metadata(
    attribute: TokenStream,
    fallback: &str,
    source_file: String,
) -> syn::Result<ComponentMetadata> {
    if attribute.is_empty() {
        return Ok(ComponentMetadata {
            id: fallback.to_owned(),
            group: Some(source_file),
            update: None,
        });
    }
    let values =
        Punctuated::<MetaNameValue, Token![,]>::parse_terminated.parse(attribute.into())?;
    let mut id = None;
    let mut group = None;
    let mut update = None;
    for value in values {
        let path = value.path.clone();
        let key = path
            .get_ident()
            .map(|ident| ident.to_string())
            .ok_or_else(|| {
                syn::Error::new_spanned(&path, "component metadata keys must be identifiers")
            })?;
        let Expr::Lit(expression) = value.value else {
            return Err(syn::Error::new_spanned(
                path,
                "component metadata values must be string literals",
            ));
        };
        let Lit::Str(literal) = expression.lit else {
            return Err(syn::Error::new_spanned(
                expression,
                "component metadata values must be string literals",
            ));
        };
        if literal.value().is_empty() {
            return Err(syn::Error::new_spanned(
                literal,
                "component metadata values must not be empty",
            ));
        }
        match key.as_str() {
            "id" if id.is_none() => id = Some(literal.value()),
            "group" if group.is_none() => group = Some(literal.value()),
            "update" if update.is_none() => update = Some(literal.parse::<syn::Path>()?),
            "id" | "group" | "update" => {
                return Err(syn::Error::new_spanned(
                    path,
                    "component metadata key is duplicated",
                ));
            }
            _ => {
                return Err(syn::Error::new_spanned(
                    path,
                    "expected `id = \"...\"`, optional `group = \"...\"`, and optional `update = \"path::to::handler\"`",
                ));
            }
        }
    }
    Ok(ComponentMetadata {
        id: id.unwrap_or_else(|| fallback.to_owned()),
        group: Some(group.unwrap_or(source_file)),
        update,
    })
}

fn schema_metadata(
    attribute: TokenStream,
    fallback: &str,
    source_file: String,
) -> syn::Result<SchemaMetadata> {
    if attribute.is_empty() {
        return Ok(SchemaMetadata {
            id: fallback.to_owned(),
            group: Some(source_file),
        });
    }
    let values =
        Punctuated::<MetaNameValue, Token![,]>::parse_terminated.parse(attribute.into())?;
    let mut id = None;
    let mut group = None;
    for value in values {
        let path = value.path.clone();
        let key = path
            .get_ident()
            .map(|ident| ident.to_string())
            .ok_or_else(|| {
                syn::Error::new_spanned(&path, "schema metadata keys must be identifiers")
            })?;
        let Expr::Lit(expression) = value.value else {
            return Err(syn::Error::new_spanned(
                path,
                "schema metadata values must be string literals",
            ));
        };
        let Lit::Str(literal) = expression.lit else {
            return Err(syn::Error::new_spanned(
                expression,
                "schema metadata values must be string literals",
            ));
        };
        if literal.value().is_empty() {
            return Err(syn::Error::new_spanned(
                literal,
                "schema metadata values must not be empty",
            ));
        }
        match key.as_str() {
            "id" if id.is_none() => id = Some(literal.value()),
            "group" if group.is_none() => group = Some(literal.value()),
            "id" | "group" => {
                return Err(syn::Error::new_spanned(
                    path,
                    "schema metadata key is duplicated",
                ));
            }
            _ => {
                return Err(syn::Error::new_spanned(
                    path,
                    "expected `id = \"...\"` and optional `group = \"...\"`",
                ));
            }
        }
    }
    Ok(SchemaMetadata {
        id: id.unwrap_or_else(|| fallback.to_owned()),
        group: Some(group.unwrap_or(source_file)),
    })
}

#[cfg(test)]
mod tests {
    use super::{action_returns_result, store_action_event, type_name};
    use syn::parse_quote;

    #[test]
    fn action_values_preserve_success_types_and_unit_compatibility() {
        use super::action_value_type;
        for output in [
            syn::ReturnType::Default,
            parse_quote!(-> ()),
            parse_quote!(-> Result<(), JsValue>),
        ] {
            assert!(action_value_type(&output).is_none());
        }
        for output in [
            parse_quote!(-> OutputAlias),
            parse_quote!(-> std::result::Result<OutputAlias, JsValue>),
            parse_quote!(-> ::core::result::Result<OutputAlias, JsValue>),
        ] {
            assert_eq!(
                type_name(&action_value_type(&output).unwrap()),
                "OutputAlias"
            );
        }
        assert_eq!(
            type_name(&action_value_type(&parse_quote!(-> domain::Result<u32>)).unwrap()),
            "domain::Result<u32>"
        );
    }

    #[test]
    fn recognizes_only_standard_action_result_paths() {
        for output in [
            parse_quote!(-> Result<(), JsValue>),
            parse_quote!(-> std::result::Result<(), JsValue>),
            parse_quote!(-> core::result::Result<(), JsValue>),
            parse_quote!(-> ::std::result::Result<(), JsValue>),
            parse_quote!(-> ::core::result::Result<(), JsValue>),
        ] {
            assert!(action_returns_result(&output));
        }
        // This domain value has no Try implementation; the action must keep
        // serializing it as an ordinary value rather than using a question mark.
        assert!(!action_returns_result(
            &parse_quote!(-> domain::Result<u32>)
        ));
        assert!(!action_returns_result(&syn::ReturnType::Default));
    }

    #[test]
    fn store_event_requires_an_owned_sink_first_after_self() {
        let method = parse_quote!(
            fn save(&mut self, events: &mut voo::StoreEvents<Saved>, count: u32) {}
        );
        let attribute = parse_quote!(#[voo::action(event = "orderSaved")]);
        let event = store_action_event(&method, &attribute).unwrap().unwrap();
        assert_eq!(event.name.value(), "orderSaved");
        assert_eq!(type_name(event.payload), "Saved");

        let wrong_position = parse_quote!(
            fn save(&mut self, count: u32, events: &mut voo::StoreEvents<Saved>) {}
        );
        assert!(
            store_action_event(&wrong_position, &attribute)
                .err()
                .unwrap()
                .to_string()
                .contains("first parameter after self")
        );
        let borrowed = parse_quote!(
            fn save(&mut self, events: &mut voo::StoreEvents<&str>) {}
        );
        assert!(
            store_action_event(&borrowed, &attribute)
                .err()
                .unwrap()
                .to_string()
                .contains("owned ABI payload")
        );
    }
}

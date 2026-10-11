//go:build js && wasm

// Package vooya bridges a synchronous Go model to an instance-scoped Vooya Store.
package vooya

import (
	"encoding/json"
	"fmt"
	"syscall/js"
)

// Model implements application logic without depending on syscall/js.
// Dispatch must return promptly; do not block a JavaScript callback on I/O.
type Model interface {
	Snapshot() any
	Dispatch(action string, arguments json.RawMessage) error
}

type response struct {
	Snapshot any     `json:"snapshot"`
	Error    *string `json:"error,omitempty"`
}

// Run publishes the model and keeps main alive until the worker requests disposal.
// Each Store owns one worker and one Go runtime; callbacks are released on exit.
func Run(model Model) {
	done := make(chan struct{})
	closed := false
	encode := func(action func() error) (result any) {
		defer func() {
			if cause := recover(); cause != nil {
				bytes, _ := json.Marshal(map[string]string{"error": fmt.Sprintf("Go Store panic: %v", cause)})
				result = string(bytes)
			}
		}()
		var failure error
		if action != nil {
			failure = action()
		}
		value := response{Snapshot: model.Snapshot()}
		if failure != nil {
			message := failure.Error()
			value.Error = &message
		}
		bytes, err := json.Marshal(value)
		if err != nil {
			bytes, _ = json.Marshal(map[string]string{"error": "Go snapshot serialization failed: " + err.Error()})
		}
		return string(bytes)
	}
	snapshot := js.FuncOf(func(this js.Value, args []js.Value) any { return encode(nil) })
	dispatch := js.FuncOf(func(this js.Value, args []js.Value) any {
		return encode(func() error {
			if len(args) != 2 || args[0].Type() != js.TypeString || args[1].Type() != js.TypeString {
				return fmt.Errorf("invalid Go dispatch arguments")
			}
			return model.Dispatch(args[0].String(), json.RawMessage(args[1].String()))
		})
	})
	dispose := js.FuncOf(func(this js.Value, args []js.Value) any {
		if !closed {
			closed = true
			close(done)
		}
		return nil
	})
	defer snapshot.Release()
	defer dispatch.Release()
	defer dispose.Release()
	defer js.Global().Delete("__vooyaGoBridge")
	js.Global().Set("__vooyaGoBridge", map[string]any{
		"snapshot": snapshot, "dispatch": dispatch, "dispose": dispose,
	})
	js.Global().Get("__vooyaGoReady").Invoke()
	<-done
}

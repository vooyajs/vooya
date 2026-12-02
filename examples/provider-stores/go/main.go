//go:build js && wasm

package main

import (
	"math"
	"syscall/js"
)

func createCounter() js.Func {
	var count uint32
	var dispatch js.Func
	dispatch = js.FuncOf(func(_ js.Value, args []js.Value) any {
		switch args[0].String() {
		case "read":
			return map[string]any{"count": count, "label": "counter"}
		case "reset":
			count = 0
		case "add":
			if len(args) != 2 || args[1].Type() != js.TypeNumber {
				return "expected an i32 delta"
			}
			delta := args[1].Float()
			if math.Trunc(delta) != delta || delta < math.MinInt32 || delta > math.MaxInt32 {
				return "expected an i32 delta"
			}
			next := int64(count) + int64(delta)
			if next < 0 || next > math.MaxUint32 {
				return "counter result is outside u32"
			}
			count = uint32(next)
		case "dispose":
			dispatch.Release()
		}
		return nil
	})
	return dispatch
}

func main() {
	done := make(chan struct{})
	create := js.FuncOf(func(js.Value, []js.Value) any { return createCounter() })
	stop := js.FuncOf(func(js.Value, []js.Value) any {
		close(done)
		return nil
	})
	defer create.Release()
	defer stop.Release()
	js.Global().Get("registerCounter").Invoke(create, stop)
	<-done
}

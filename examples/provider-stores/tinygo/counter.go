package main

import "unsafe"

const label = "counter"

var count uint32

//go:wasmexport counter_count
func counterCount() uint32 {
	return count
}

//go:wasmexport counter_add
func counterAdd(delta int32) uint32 {
	next := int64(count) + int64(delta)
	if next < 0 || next > 0xffffffff {
		return 0
	}
	count = uint32(next)
	return 1
}

//go:wasmexport counter_reset
func counterReset() {
	count = 0
}

//go:wasmexport counter_label
func counterLabel() uintptr {
	return uintptr(unsafe.Pointer(unsafe.StringData(label)))
}

//go:wasmexport counter_label_len
func counterLabelLen() uint32 {
	return uint32(len(label))
}

func main() {}

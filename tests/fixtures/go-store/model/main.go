package main

import (
	"encoding/json"
	"example.com/rational"
	"fmt"

	vooya "github.com/vooyajs/vooya/provider-go"
)

type statistics struct {
	Value int32  `json:"value"`
	Label string `json:"label"`
}

func (s *statistics) Snapshot() any { return *s }
func (s *statistics) Dispatch(action string, raw json.RawMessage) error {
	switch action {
	case "add":
		var args []int32
		if err := json.Unmarshal(raw, &args); err != nil {
			return err
		}
		if len(args) != 1 {
			return fmt.Errorf("add expects one argument")
		}
		next := int64(s.Value) + int64(args[0])
		if next < -2147483648 || next > 2147483647 {
			return fmt.Errorf("value overflow")
		}
		s.Value = int32(next)
		s.Label = rational.Label(next)
	case "reset":
		s.Value, s.Label = 0, "ready"
	case "rename":
		var args []string
		if err := json.Unmarshal(raw, &args); err != nil {
			return err
		}
		if len(args) != 1 {
			return fmt.Errorf("rename expects one argument")
		}
		s.Label = args[0]
	case "panic":
		panic("intentional model panic")
	case "fail":
		return fmt.Errorf("intentional model error")
	default:
		return fmt.Errorf("unknown action %s", action)
	}
	return nil
}

func main() { vooya.Run(&statistics{Label: "ready"}) }

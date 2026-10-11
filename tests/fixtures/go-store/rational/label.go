package rational

import "math/big"

func Label(value int64) string { return new(big.Rat).SetFrac64(value, 3).RatString() }

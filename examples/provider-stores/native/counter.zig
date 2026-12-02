var count: u32 = 0;
const label = "counter";

export fn counter_count() u32 {
    return count;
}
export fn counter_add(delta: i32) i32 {
    const next = @as(i64, count) + delta;
    if (next < 0 or next > 0xffffffff) return 0;
    count = @intCast(next);
    return 1;
}
export fn counter_reset() void {
    count = 0;
}
export fn counter_label() [*]const u8 {
    return label.ptr;
}
export fn counter_label_len() u32 {
    return label.len;
}

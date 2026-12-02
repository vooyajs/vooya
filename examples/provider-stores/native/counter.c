#include <stdint.h>

static uint32_t count;
static const char label[] = "counter";

uint32_t counter_count(void) { return count; }
const char *counter_label(void) { return label; }
uint32_t counter_label_len(void) { return sizeof(label) - 1; }

int counter_add(int32_t delta) {
    int64_t next = (int64_t)count + delta;
    if (next < 0 || next > UINT32_MAX) return 0;
    count = (uint32_t)next;
    return 1;
}

void counter_reset(void) { count = 0; }

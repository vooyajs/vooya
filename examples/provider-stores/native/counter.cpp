#include <stdint.h>

class Counter {
public:
    uint32_t value() const { return count; }
    bool add(int32_t delta) {
        const int64_t next = static_cast<int64_t>(count) + delta;
        if (next < 0 || next > UINT32_MAX) return false;
        count = static_cast<uint32_t>(next);
        return true;
    }
    void reset() { count = 0; }

private:
    uint32_t count = 0;
};

static Counter store;
static constexpr char label[] = "counter";

extern "C" {
uint32_t counter_count() { return store.value(); }
int counter_add(int32_t delta) { return store.add(delta); }
void counter_reset() { store.reset(); }
const char *counter_label() { return label; }
uint32_t counter_label_len() { return sizeof(label) - 1; }
}

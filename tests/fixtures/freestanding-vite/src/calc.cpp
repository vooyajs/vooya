extern "C" __attribute__((export_name("calc")))
int calc(int value) {
    return value * 2 + 1;
}

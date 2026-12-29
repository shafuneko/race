#define FIRING_ORDER_NO_APP
#include "firing-order.hpp"
#ifndef CALIBRATE
#include "levels.inc"
#endif

#define API(name) extern "C" __attribute__((export_name(#name)))
static std::vector<EngineSpec> catalog;
static std::unique_ptr<Engine> engine;
static std::unique_ptr<Studio> studio;
static AutoDriver driver;
static float output[512];
static double levels[4];
static bool starting, popping;

API(count) int count() {
    if (catalog.empty()) {
        catalog = makeEngines();
        #include "profiles.inc"
    }
    return static_cast<int>(catalog.size());
}

// Inspect the compiled preset without reading private simulation state.
API(profileInfo) double* profileInfo(int id) {
    if (id < 0 || id >= count()) __builtin_trap();
    const auto& s = catalog[id];
    static double info[10];
    info[0] = s.cyl.size();
    info[1] = s.litres;
    info[2] = s.idle;
    info[3] = s.redline;
    info[4] = s.boostBar;
    info[5] = s.gears;
    info[6] = s.shiftTime;
    info[7] = s.bov == Valve::Flutter;
    info[8] = s.bov == Valve::BlowOff;
    info[9] = s.kind == Kind::Rotary;
    return info;
}

API(setup) double* setup(int id) {
    if (id < 0 || id >= count()) __builtin_trap();
#ifdef CALIBRATE
    engine.reset(new Engine(catalog[id]));
    levels[0] = engine->gEx;
    levels[1] = engine->gIn;
    levels[2] = engine->gMech;
    levels[3] = engine->dragK;
#else
    // Cache all four results of calibrateLevels outside the audio callback.
    engine.reset(new Engine(catalog[id], false));
    engine->gEx = gains[id][0];
    engine->gIn = gains[id][1];
    engine->gMech = gains[id][2];
    engine->dragK = gains[id][3];
#endif
    studio.reset(new Studio());
    driver.reset();
    starting = popping = false;
    return levels;
}

API(namePtr) const char* namePtr(int id) {
    if (id < 0 || id >= count()) __builtin_trap();
    return catalog[id].name.c_str();
}

API(start) void start() {
    engine->release();
    engine->start();
    starting = true;
}

// Same block size, level and ending fade as upstream renderFile.
API(demo) float* demo(int mic, double left) {
    constexpr int block = 256;
    studio->mic = mic;
    studio->volume = 0.9;
    driver.drive(*engine, double(block) / RATE);
    studio->render(*engine, output, block, clampd(left / 0.6, 0, 1),
                   clampd((left - double(block) / RATE) / 0.6, 0, 1));
    return output;
}

API(flutter) double flutter() { return engine->bovT; }
API(pop) double pop() {
    double strength = 0;
    for (const auto& b : engine->banks)
        if (b.popEnv > 0.02) strength = std::max(strength, b.popAmp / 100.0);
    const bool previous = popping;
    popping = strength > 0;
    return previous ? 0 : strength;
}

API(render) float* render(int n, double rpm, double gas, int cut, int mic,
                         int target, double brake, double clutch, int replay) {
    if (n < 0 || n > 256 || !engine) __builtin_trap();
    auto& e = *engine;
    studio->mic = mic;
    // Let the native starter run in neutral. hold() freezes the startup
    // clock, so end a cold start before handing rpm back to the game.
    if (starting && (replay || gas > 0 || rpm > 1.4 * e.spec.idle || e.startT < 0)) {
        // Switch to the external-rpm contract without reallocating or
        // dropping the accumulated pipe and room state on a quick launch.
        if (e.startT >= 0) {
            e.starter = e.catchT = 0;
            e.startT = -1;
        }
        starting = false;
    }
    if (!starting) {
        if (!e.holdRpm && !e.telemetry().running) e.warmStart();
        // The game supplies rpm and has its own traction control. Upstream's
        // internal TC would cut spark in low gears, dumping fuel into the
        // exhaust and causing pops during full-throttle acceleration.
        e.setTraction(false);
        e.hold(rpm, gas, cut, true, double(n) / RATE);
        e.setBrake(brake);
        e.setClutch(clutch);
        const auto state = e.telemetry();
        const int gear = std::min(target, e.spec.gears);
        if (!state.shifting && gear != state.gear) {
            if (gear == 0) e.neutral();
            else e.shift(gear > state.gear ? 1 : -1);
        }
    }
    studio->render(*engine, output, n);
    return output;
}

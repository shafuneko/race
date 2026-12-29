#define FIRING_ORDER_NO_APP
#include "firing-order.cpp"
#ifdef __wasm__
// Independent upstream renderFile loop. No bridge, no cached calibration.
extern "C" __attribute__((export_name("run")))
float* run(int id, int mic, int blocks) {
    static std::vector<float> samples;
    const auto specs = makeEngines();
    Engine e(specs.at(id));
    Studio studio;
    AutoDriver driver;
    studio.mic = mic;
    studio.volume = 0.9;
    e.start();
    constexpr int n = 256;
    samples.resize(blocks*n*2);
    for (int k=0; k<blocks; ++k) {
        driver.drive(e,double(n)/RATE);
        const double left = double((blocks-k)*n)/RATE;
        studio.render(e,samples.data()+k*n*2,n,clampd(left/0.6,0,1),
                      clampd((left-double(n)/RATE)/0.6,0,1));
    }
    return samples.data();
}
#else
int main(int argc, char** argv) {
    const auto specs = makeEngines();
    if (argc == 1) {
        int i=0;
        for (const auto& s : specs) std::printf("%d %s\n",i++,s.name.c_str());
        return 0;
    }
    if (argc != 5) return 3;
    const auto& spec = specs.at(std::atoi(argv[1]));
    Engine e(spec);
    Studio studio;
    AutoDriver driver;
    const int mic = std::atoi(argv[2]);
    studio.mic = mic;
    const bool demo = std::atoi(argv[3]) != 0;
    if (demo) { e.start(); studio.volume = 0.9; }
    else e.warmStart();
    auto file = std::fopen(argv[4], "wb");
    if (!file) return 1;
    constexpr int n = 256;
    const int blocks = demo ? 2250 : 750;
    float out[2*n];
    for (int k=0; k<blocks; ++k) {
        const double dt = double(n)/RATE;
        if (demo) {
            driver.drive(e,dt);
            const double left = double((blocks-k)*n)/RATE;
            studio.render(e,out,n,clampd(left/0.6,0,1),clampd((left-dt)/0.6,0,1));
        } else {
            e.hold(k<500 ? 1600+10*k : 6600-12*(k-500), k<500 ? 1 : 0, k>=480 && k<490,true,dt);
            studio.render(e,out,n);
        }
        if (std::fwrite(out,sizeof(float),2*n,file)!=2*n) return 2;
    }
    return std::fclose(file);
}
#endif

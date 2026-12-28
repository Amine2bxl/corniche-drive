// The other cars: the whole body is one mesh, and alpha of its points says what each surface is (Pipeline/corniche_world/traffic.py). UV1 = roughness, metal.
// Signals: paint of the car, then its brake lamps. Signals2: how much its lamps are on, a number of its own, both from 0 to 1.
float Kind = floor(Paint.a * 255.0 / 40.0 + 0.5);
float Lacquer = step(abs(Kind - 1.0), 0.5), Glass = step(abs(Kind - 2.0), 0.5), Head = step(abs(Kind - 3.0), 0.5), Tail = step(abs(Kind - 4.0), 0.5);
float3 Colour = lerp(C.FromBytes(Paint.rgb), Signals.rgb, Lacquer);
Roughness = lerp(max(UV1.x, 0.08), 0.35, Lacquer);
Metallic = lerp(UV1.y, 0.35, Lacquer);
Specular = 0.5;
Coat = max(Lacquer, Glass);
CoatRough = 0.04;

// Dust from the road, on the sills and behind the wheels; some owners wash their car, some do not. Rain takes it off and makes everything smooth.
float2 Side = float2(Local.x + 0.7 * Local.y, Local.z);
float Cloud = Noise.SampleGrad(NoiseSampler, Side / 0.83, float2(length(PositionX), 0.0), float2(0.0, length(PositionY))).r;
float Grime = saturate(smoothstep(0.85, 0.15, Local.z) * (0.25 + 0.75 * Cloud) * (0.25 + 0.75 * Signals2.y)) * 0.55 * (1.0 - 0.75 * Weather.x) * (1.0 - Glass);
Colour = lerp(Colour, float3(0.23, 0.205, 0.17), Grime);
Metallic *= 1.0 - Grime;
Coat *= 1.0 - 0.85 * Grime;
Roughness = lerp(Roughness, 0.85, Grime);
Roughness = lerp(Roughness, 0.25 + 0.3 * Roughness, 0.7 * Weather.x);

// Candelas per square metre. By day the lamps in front are on as well, faintly; those at the back light up under braking.
Emissive = Head * float3(1.0, 0.95, 0.85) * lerp(5000.0, 90000.0, Signals2.x) + Tail * float3(1.0, 0.03, 0.01) * (2600.0 * Signals2.x + 15000.0 * Signals.w);
return Colour;

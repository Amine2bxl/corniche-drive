// What a tyre leaves on the ground, as the share of light that still comes back from it. Tint: darkness at both ends, then 1 on soft ground. Tint2: chance, nothing, length in metres, metres since the mark began.
float2 P = float2(Tint2.w + UV0.x * Tint2.z, UV0.y * 2.0 - 1.0);
float Beside = abs(P.y), Dark = lerp(Tint.x, Tint.y, UV0.x);

// The road only shows where nothing stands on it: a mark lies on the surface, it is not painted on what is above.
float Above = abs(Behind * dot(ToEye, VertexNormal));
float There = 1.0 - smoothstep(0.03, 0.07, Above);

// The shoulders carry most of the load, the grooves none. Rubber stays on the tops of the stones first.
float3x2 At = float3x2(Position.xy, PositionX.xy, PositionY.xy);
float Grain = C.Look(Noise, NoiseSampler, C.Over(At, 0.31)).a, Patch = C.Look(Noise, NoiseSampler, C.Over(C.Turned(At), 1.7)).r;
float Groove = max(C.Bell(Beside - 0.20, 0.045), C.Bell(Beside - 0.60, 0.050));
float Tread = (1.0 - 0.60 * Groove) * lerp(0.72, 1.0, smoothstep(0.35, 0.85, Beside)) * (1.0 - smoothstep(0.88, 1.0, Beside));
float Rubber = smoothstep(0.92, 0.30, Grain + 0.25 * Patch - 0.95 * (Dark - 0.35)) * saturate(1.35 * Dark) * Tread;
// Water hides it.
Rubber *= 1.0 - 0.65 * Weather.x;

// On soft ground the wheel turns the earth up: a rut with ragged edges.
float Torn = saturate(Dark * 1.6) * (1.0 - smoothstep(0.55 + 0.4 * Patch, 0.75 + 0.4 * Patch, Beside)) * lerp(0.55, 1.0, Grain);
float3 Left = lerp(lerp(1.0, 0.30, Rubber), lerp(1.0, float3(0.62, 0.55, 0.46), Torn), saturate(Tint.z));
return lerp(1.0, Left, There);

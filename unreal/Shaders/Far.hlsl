// Land beyond the map, 3 to 65 km away: the colour that a satellite sees, a grain finer than its pixels, and at night the lights of the towns. World-space normal.
float3x2 P = float3x2(Position.xy, PositionX.xy, PositionY.xy);
float3 Seen = C.Look(Land, LandSampler, float3x2(UV0, UV0X, UV0Y)).rgb;
float2 Grain = C.Look(Noise, NoiseSampler, P / 720.0).ra + C.Look(Noise, NoiseSampler, C.Turned(P) / 133.0).ga - 1.0;
float Steep = 1.0 - VertexNormal.z;
float3 Colour = Seen * (1.0 + 0.40 * Grain.x + 0.35 * Grain.y);
// Seen from above cliffs are thin lines; from the side they are walls of pale limestone.
Colour = lerp(Colour, float3(0.33, 0.31, 0.275) * (0.85 + 0.4 * Grain.x), smoothstep(0.34, 0.56, Steep + 0.10 * Grain.y) * 0.8);
Emissive = C.Look(Lights, LightsSampler, float3x2(UV0, UV0X, UV0Y)).rrr * lerp(float3(1.0, 0.62, 0.30), float3(1.0, 0.86, 0.68), saturate(0.5 + 1.5 * Grain.y)) * (Glow * Weather.w);
Roughness = 0.92;
Specular = 0.25;
Normal = VertexNormal;
C.Soak(0.8 * Weather.x, 0.0, 0.8, Colour, Roughness, Specular);
return max(Colour, 0.004);

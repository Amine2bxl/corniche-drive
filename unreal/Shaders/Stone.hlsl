// Masonry, concrete, paving, kerbs, roofs and rendered walls, laid along UV0 in metres. Tangent-space normal.
float Wetness = Weather.x, Puddles = Weather.y, Rain = Weather.z;
float3x2 Laid = float3x2(UV0, UV0X, UV0Y), UV = Laid / Metres, Around = C.Leaning(Position, PositionX, PositionY);
float4 Wide = C.Look(Noise, NoiseSampler, Around / 29.0);
float4 Middle = C.Look(Noise, NoiseSampler, Around / 5.3);

// The same picture a second time, moved and turned over, wherever the noise says so: no pattern repeats over a long wall.
FCorniche::FLayer A = C.Layer(ColourMap, ColourMapSampler, NormalMap, NormalMapSampler, ArmMap, ArmMapSampler, UV);
FCorniche::FLayer B = C.Layer(ColourMap, ColourMapSampler, NormalMap, NormalMapSampler, ArmMap, ArmMapSampler, C.Moved(C.Mirrored(UV), float2(0.37, 0.5)));
B.Bump.x = -B.Bump.x;
FCorniche::FLayer S = C.Mixed(A, B, C.Through(smoothstep(0.42, 0.58, Middle.r), C.Luminance(C.Relief(ColourMap, ColourMapSampler, A.Colour)) * 0.5, 3.0));
float3 Relief = C.Relief(ColourMap, ColourMapSampler, S.Colour);

float3 Base = lerp(Tone.rgb, C.FromBytes(Paint.rgb) * Tone.rgb, Painted);
float3 Colour = Base * lerp(1.0, Relief, Contrast) * (1.0 + Variation * (Wide.r + 0.6 * Middle.g - 0.8));

// Rain draws dark streaks down upright faces, and lichen likes the tops.
float Upright = 1.0 - smoothstep(0.25, 0.6, abs(VertexNormal.z));
float Streak = C.Look(Noise, NoiseSampler, C.Over(Laid, float2(3.1, 34.0))).b * C.Look(Noise, NoiseSampler, C.Moved(C.Over(Laid, float2(23.0, 1e6)), float2(0.0, 0.3))).r;
Colour *= 1.0 - Dirt * Upright * smoothstep(0.22, 0.62, Streak);
float Top = smoothstep(0.55, 0.9, VertexNormal.z);
Colour = lerp(Colour, Colour * float3(0.62, 0.62, 0.52), Dirt * Top * smoothstep(0.55, 0.95, Middle.r * 0.5 + Wide.g * 0.5));

// Red and white kerbs of the circuit: 32 pairs in each piece of 65 m.
float Racing = Stripes * step(0.5, Paint.a);
float Red = step(frac(UV0.y / 2.03125), 0.5);
Colour = lerp(Colour, lerp(float3(0.66, 0.65, 0.62), float3(0.50, 0.030, 0.025), Red) * (0.75 + 0.25 * Relief) * (0.8 + 0.3 * Middle.g), Racing);

Roughness = saturate(lerp(S.Arm.g * RoughScale, 0.5, Racing));
Occlusion = lerp(1.0, S.Arm.r, 0.8);
Specular = 0.35;
float Open = 1.0 - Shelter * smoothstep(0.2, 0.9, Paint.g);
float Pool = Open * Top * smoothstep(1.0 - 0.55 * Puddles, 1.1 - 0.55 * Puddles, 0.7 * Middle.g + 0.3 * Wide.g) * step(0.01, Puddles);
float Film = Open * Wetness * lerp(0.45, 1.0, Top);
C.Soak(Film, Pool, 0.7, Colour, Roughness, Specular);
float3 N = float3(S.Bump.xy * Bumps * (1.0 - 0.95 * Pool), S.Bump.z);
if (Rain > 0.01) N.xy += C.Rings(Position.xy, Time, Rain) * Pool;
Normal = normalize(N);
return max(Colour, 0.004);

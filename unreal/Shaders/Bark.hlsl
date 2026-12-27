// Bark. UV0 = metres around the trunk, the same on both sides of it, and metres along. Tangent-space normal.
float3x2 At = float3x2(UV0, UV0X, UV0Y) / Metres;
FCorniche::FLayer S = C.Layer(ColourMap, ColourMapSampler, NormalMap, NormalMapSampler, ArmMap, ArmMapSampler, At);
float4 Stains = C.Look(Noise, NoiseSampler, C.Leaning(Position, PositionX, PositionY) / 3.7);
float3 Colour = C.FromBytes(Paint.rgb) * lerp(1.0, C.Relief(ColourMap, ColourMapSampler, S.Colour), 0.9) * (0.75 + 0.5 * Stains.r);
// Lichen on the side where the sun never comes.
Colour = lerp(Colour, float3(0.17, 0.18, 0.12), 0.45 * smoothstep(0.55, 0.85, Stains.g) * smoothstep(0.1, 0.8, -VertexNormal.y));
Colour *= lerp(0.85, 1.12, Tint.a);
Roughness = saturate(S.Arm.g);
Occlusion = S.Arm.r;
Specular = 0.3;
C.Soak(0.8 * Weather.x, 0.0, 0.8, Colour, Roughness, Specular);
Normal = S.Bump;
return max(Colour, 0.004);

// Galvanised or painted steel with rust in its scratches. Tangent-space normal.
float4 Wide = C.Look(Noise, NoiseSampler, C.Leaning(Position, PositionX, PositionY) / 6.7);
float4 Fine = C.Look(Noise, NoiseSampler, float3x2(UV0, UV0X, UV0Y) / 0.9);
float Rusty = Rust * smoothstep(0.78, 0.92, 0.6 * Wide.r + 0.4 * Fine.a);
float3 Colour = Tone.rgb * (0.86 + 0.28 * Wide.g) * (0.94 + 0.12 * Fine.r);
Colour = lerp(Colour, float3(0.16, 0.055, 0.020) * (0.6 + 0.8 * Fine.r), Rusty);
Metallic = Metal * (1.0 - Rusty);
Roughness = lerp(Rough + 0.20 * (Fine.g - 0.5), 0.88, Rusty);
Specular = 0.5;
float Film = Weather.x * (1.0 - smoothstep(0.2, 0.9, Paint.g));
Roughness = lerp(Roughness, 0.14 + 0.3 * Roughness, 0.8 * Film);
Occlusion = 1.0;
Normal = float3(0.0, 0.0, 1.0);
return Colour;

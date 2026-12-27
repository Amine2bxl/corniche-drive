// Small pieces: colour of the points, of the placement where alpha says so; UV1 = roughness, metal.
float4 Fine = C.Look(Noise, NoiseSampler, C.Leaning(Position, PositionX, PositionY) / 1.7);
float3 Colour = C.FromBytes(Paint.rgb) * lerp(1.0, C.FromBytes(Tint.rgb), step(0.5, Paint.a));
Colour *= 0.80 + 0.25 * Fine.r + 0.10 * (Tint.a - 0.5);
Roughness = saturate(UV1.x + 0.16 * (Fine.g - 0.5));
Metallic = UV1.y;
Specular = 0.45;
C.Soak(0.5 * Weather.x, 0.0, 0.3 * (1.0 - Metallic), Colour, Roughness, Specular);
return Colour;

// Boats: colour of the points, of the placement where alpha is 1; UV1 = roughness, metal. Alpha from 0.2 to 0.4 marks the windows behind which there is light at night, little or much.
float4 Fine = C.Look(Noise, NoiseSampler, C.Leaning(Position, PositionX, PositionY) / 2.3);
float3 Colour = C.FromBytes(Paint.rgb) * lerp(1.0, C.FromBytes(Tint.rgb), step(0.75, Paint.a));
Colour *= 0.92 + 0.12 * Fine.r;
// Salt and weed at the water line.
Colour *= lerp(float3(0.62, 0.66, 0.52), 1.0, smoothstep(0.02, 0.16, Position.z + 0.10 * (Fine.g - 0.5)));
Roughness = saturate(UV1.x + 0.06 * (Fine.g - 0.5));
Metallic = UV1.y;
Specular = 0.5;
float Window = smoothstep(0.12, 0.2, Paint.a) * (1.0 - smoothstep(0.4, 0.48, Paint.a));
float Home = smoothstep(0.35, 0.6, Weather.w + 0.25 * (Tint.a - 0.5)) * step(0.60, frac(Tint.a * 7.31));
// Smoked glass, and lamps here and there behind it.
float Room = C.Look(Noise, NoiseSampler, C.Leaning(Position, PositionX, PositionY) / 11.0).g;
Emissive = Window * Home * float3(1.0, 0.70, 0.40) * lerp(1.2, 13.0, saturate((Paint.a - 0.2) / 0.2)) * (0.25 + 1.5 * Room * Room);
C.Soak(0.5 * Weather.x, 0.0, 0.0, Colour, Roughness, Specular);
return Colour;

// Walls that nobody sees from near: their windows are painted. UV1 counts bays and storeys; alpha of the paint holds the kind of house and a number of its own.
float Kind = floor(Paint.a / 0.25 + 0.001);
float Number = saturate((Paint.a - 0.25 * Kind) / 0.2);
float Night = Weather.w;
float2 Cell = floor(UV1 + float2(0.0, 1e-4)), In = UV1 - Cell;
float3 Chance = C.Hash3(Cell + Number * 613.0 + floor(Position.xy / 41.0));
float3x2 Laid = float3x2(UV0, UV0X, UV0Y);
float4 Wide = C.Look(Noise, NoiseSampler, C.Leaning(Position, PositionX, PositionY) / 23.0);
float4 Streaks = C.Look(Noise, NoiseSampler, C.Over(Laid, float2(3.1, 34.0)));
FCorniche::FLayer S = C.Layer(ColourMap, ColourMapSampler, NormalMap, NormalMapSampler, ArmMap, ArmMapSampler, Laid / 1.7);
float3 Colour = C.FromBytes(Paint.rgb) * 0.80 * lerp(1.0, C.Relief(ColourMap, ColourMapSampler, S.Colour), 0.35) * (0.94 + 0.10 * Wide.r);
Colour *= 1.0 - 0.16 * smoothstep(0.62, 1.0, Streaks.b * 0.6 + Wide.g * 0.5);
float Rough = 0.88;
Emissive = 0.0;
Specular = 0.35;

// Opening of this bay, in shares of the bay and of the storey: middle, half width, sill, head.
float4 Hole = Kind > 1.5 ? float4(0.5, 0.36, 0.04, 0.78) : Kind > 0.5 ? float4(0.5, 0.17, 0.05, 0.78) : float4(0.5, 0.17, 0.30, 0.76);
float Soft = 0.004 + 0.0004 * Depth;
float Across = abs(In.x - Hole.x);
float Up = smoothstep(Hole.z - Soft, Hole.z + Soft, In.y) * smoothstep(Hole.w + Soft, Hole.w - Soft, In.y);
float Window = Up * smoothstep(Hole.y + Soft, Hole.y - Soft, Across) * step(0.001, UV1.x);
float Leaf = Up * step(Kind, 1.5) * smoothstep(Hole.y - Soft, Hole.y + Soft, Across) * smoothstep(2.0 * Hole.y + Soft, 2.0 * Hole.y - Soft, Across) * step(0.001, UV1.x);
float Closed = step(Chance.x, 0.22) * step(Kind, 1.5);
float3 ShutterTone = C.FromBytes(lerp(lerp(float3(0.30, 0.42, 0.36), float3(0.33, 0.44, 0.54), step(0.33, Number)), float3(0.62, 0.66, 0.64), step(0.66, Number)));
float Slats = 0.8 + 0.2 * sin(In.y * 260.0) * saturate(1.0 - Depth / 120.0);
Colour = lerp(Colour, ShutterTone * Slats, saturate(Leaf + Window * Closed) * 0.95);

float Glass = Window * (1.0 - Closed);
float Frame = Glass * (1.0 - smoothstep(0.006, 0.006 + Soft, min(abs(Across), abs(Across - Hole.y)) * 1.0));
float Shade = smoothstep(Hole.w - 0.16, Hole.w, In.y);
float3 Room = lerp(float3(0.030, 0.034, 0.038), float3(0.30, 0.28, 0.25), step(0.62, Chance.y) * 0.6) * (1.0 - 0.75 * Shade);
Colour = lerp(Colour, Room, Glass);
Colour = lerp(Colour, float3(0.55, 0.55, 0.53), Frame * 0.8);
Rough = lerp(Rough, 0.09, Glass * (1.0 - Frame));
Specular = lerp(Specular, 0.9, Glass);
float Lit = step(Chance.z, 0.30) * smoothstep(0.35, 0.8, Night + 0.25 * (Chance.y - 0.5));
Emissive = Glass * Lit * lerp(float3(1.0, 0.62, 0.30), float3(1.0, 0.80, 0.58), Chance.x) * (4.0 + 75.0 * Chance.y * Chance.y * Chance.y) * (1.0 - 0.5 * Shade);

// Long balconies of the blocks: a white slab at each floor and its shadow under it.
float Slab = step(1.5, Kind) * step(1.0, UV1.y) * step(0.001, UV1.x);
Colour = lerp(Colour, float3(0.72, 0.71, 0.68), Slab * smoothstep(0.075 + Soft, 0.075, In.y));
Colour *= 1.0 - 0.55 * Slab * smoothstep(0.80, 0.98, In.y);

C.Soak(0.5 * Weather.x, 0.0, 0.6 * (1.0 - Glass), Colour, Rough, Specular);
Roughness = Rough;
Occlusion = 1.0;
Normal = normalize(float3(S.Bump.xy * 0.7 * (1.0 - Glass), 1.0));
return max(Colour, 0.004);

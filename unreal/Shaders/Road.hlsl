// Asphalt with its wear, its repairs, its markings and its water. The normal is in world space: the grain is laid from above, so that it does not stretch in the hairpins.
float Lateral = UV0.x, Along = UV0.y, Half = UV1.x;
float Town = Paint.r, Tunnel = Paint.g, Bend = Paint.b, Circuit = Paint.a;
float Wetness = Weather.x, Puddles = Weather.y, Rain = Weather.z;
float3x2 P = float3x2(Position.xy, PositionX.xy, PositionY.xy);
float4 Wide = C.Look(Noise, NoiseSampler, P / 61.0);
float4 Middle = C.Look(Noise, NoiseSampler, C.Turned(P) / 11.0);
float4 Close = C.Look(Noise, NoiseSampler, P / 2.3);

// Two states of the surface. Monaco repaves its circuit every other year.
float Old = smoothstep(0.50, 0.80, 0.65 * Wide.r + 0.35 * Middle.r) * (1.0 - 0.9 * Circuit);
FCorniche::FLayer Sound = C.Layer(WornColour, WornColourSampler, WornNormal, WornNormalSampler, WornArm, WornArmSampler, P / 4.04);
FCorniche::FLayer Cracked = C.Layer(CrackedColour, CrackedColourSampler, CrackedNormal, CrackedNormalSampler, CrackedArm, CrackedArmSampler, C.Turned(P) / 3.0);
Sound.Colour = C.Relief(WornColour, WornColourSampler, Sound.Colour);
Cracked.Colour = C.Relief(CrackedColour, CrackedColourSampler, Cracked.Colour);
Cracked.Bump.xy = Cracked.Bump.yx;
float Share = C.Through(Old, C.Luminance(Sound.Colour) * 0.5, 3.0);
FCorniche::FLayer S = C.Mixed(Sound, Cracked, Share);

// Repairs: rectangles of younger asphalt in one lane, with a joint of bitumen around them.
float Tone = lerp(0.105, 0.066, Circuit) * (0.86 + 0.28 * Wide.g) * (1.0 + 0.12 * Share);
float2 Slab = float2(Lateral > 0.0 ? 1.0 : 0.0, floor(Along / 8.125));
float3 Chance = C.Hash3(Slab + floor(Position.xy / 64.0) * 3.0);
float2 Inside = float2(abs(abs(Lateral) - 0.5 * Half) - (0.30 + 0.45 * Chance.y) * 0.5 * Half, abs(Along - (Slab.y + 0.5) * 8.125) - (1.2 + 2.6 * Chance.z));
float Border = max(Inside.x, Inside.y) + 0.03 * (Middle.a - 0.5);
float Repaired = step(Chance.x, 0.16) * (1.0 - 0.7 * Circuit);
Tone *= lerp(1.0, 0.70 + 0.25 * Chance.y, Repaired * C.Stripe(min(Border, 0.0), 0.0, 0.0001) * step(Border, 0.0));
float Joint = Repaired * C.Stripe(Border, 0.022, 0.014);

// Cracks filled with bitumen wander along the lanes of an old road.
float Wander = abs(C.Look(Noise, NoiseSampler, C.Moved(C.Over(float3x2(UV0, UV0X, UV0Y), float2(9.0, 65.0)), floor(Position.xy / 97.0) * 0.37)).g - 0.5);
float Seal = C.Stripe(Wander, 0.006, 0.003) * smoothstep(0.55, 0.75, Wide.b * 0.5 + Wide.r * 0.5) * (1.0 - Circuit) * Old;
float Bitumen = saturate(max(Joint, Seal));

// Tyres polish two tracks in each lane; oil falls between them; dust stays where nobody drives.
float Lane = Half > 2.6 ? abs(abs(Lateral) - 0.5 * Half) : abs(Lateral);
float Tracks = C.Bell(Lane - 0.76, 0.30);
float Oil = C.Bell(Lane, 0.34) * (0.35 + 0.65 * Middle.g);
float Gutter = smoothstep(0.75, 0.05, Half - abs(Lateral) + 0.35 * (Middle.r - 0.5));
float3 Colour = Tone * S.Colour * float3(1.02, 1.0, 0.965);
Colour *= 1.0 - 0.13 * Tracks - 0.10 * Oil;
Colour = lerp(Colour, float3(0.21, 0.175, 0.130) * (0.6 + 0.4 * S.Colour), 0.42 * Gutter * (1.0 - 0.75 * Circuit) * (0.5 + Close.a));
Colour = lerp(Colour, Colour * 0.62, Tunnel * 0.6);
float Rough = saturate(lerp(0.80, 0.93, S.Arm.g) - 0.10 * Tracks - 0.10 * Oil - 0.05 * Circuit);
float3 Bump = S.Bump * float3(1.0 - 0.35 * Tracks.xx, 1.0);

// Rubber laid by the racing cars of Monaco, in bends most of all.
Colour *= 1.0 - Circuit * 0.35 * C.Bell(Lateral, 0.55 * Half) * (0.4 + 0.6 * Bend) * (0.6 + 0.4 * Middle.a);

Colour = lerp(Colour, float3(0.020, 0.019, 0.019), 0.85 * Bitumen);
Rough = lerp(Rough, 0.42, Bitumen);
Bump.xy *= 1.0 - 0.8 * Bitumen;

// Markings: French patterns, all of them whole in the 65 m of a piece. Paint is thick, then it wears off the high grains first.
float Soft = 0.006 + 0.0011 * Depth;
float Dashes = step(frac(Along / 13.0) * 13.0, 3.0);
float Warning = step(frac(Along / 4.333333) * 4.333333, 3.0);
float Centre = Half > 2.7 ? C.Stripe(Lateral, 0.055, Soft) * lerp(lerp(Dashes, Warning, smoothstep(0.28, 0.32, Bend)), 1.0, smoothstep(0.55, 0.60, Bend)) : 0.0;
float Edge = Half > 3.2 ? C.Stripe(abs(Lateral) - (Half - 0.22), 0.075, Soft) * lerp(step(frac(Along / 6.5) * 6.5, 3.0), 1.0, Circuit) * (1.0 - step(0.5, Town) * (1.0 - Circuit)) : 0.0;
float Worn = 0.30 + 0.45 * Tracks + 0.30 * (Wide.b - 0.5) + 0.35 * Share;
float Markings = max(Centre, Edge) * (1.0 - smoothstep(0.55, 0.95, Worn * 0.75 + 0.45 * Close.a * (0.5 + 0.5 * S.Arm.g)));
Colour = lerp(Colour, float3(0.62, 0.61, 0.58) * (0.82 + 0.18 * S.Colour), Markings);
Rough = lerp(Rough, 0.55, Markings);
Bump.xy *= 1.0 - 0.5 * Markings;

// Water: none in the tunnels, more in the tracks and along the gutter, hollows first.
float Open = 1.0 - smoothstep(0.2, 0.9, Tunnel);
float Hollow = 0.55 * Middle.g + 0.25 * Wide.g + 0.12 * Tracks + 0.28 * Gutter;
float Pool = Open * smoothstep(1.0 - 0.62 * Puddles, 1.10 - 0.62 * Puddles, Hollow) * step(0.01, Puddles);
float Film = Open * saturate(Wetness * (0.75 + 0.5 * Hollow));
Specular = 0.35;
C.Soak(Film, Pool, 1.0 - 0.7 * Markings, Colour, Rough, Specular);
Bump.xy *= (1.0 - 0.45 * Film) * (1.0 - 0.97 * Pool);
if (Rain > 0.01) Bump.xy += C.Rings(Position.xy, Time, Rain) * Open * max(Pool, 0.25 * Film);

Occlusion = lerp(1.0, S.Arm.r, 0.5);
Roughness = saturate(Rough);
Normal = normalize(VertexNormal + float3(Bump.xy, 0.0));
return Colour;

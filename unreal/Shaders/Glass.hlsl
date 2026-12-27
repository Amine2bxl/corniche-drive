// A pane with a room behind it, without drawing the room: the view is followed to the walls of a box. UV0 = place on the pane, UV1 = its size, metres.
float Night = Weather.w;
float3 Chance = C.Hash3(float2(Tint.a * 971.0, Tint.a * 311.0));
float3 Inward = -ToEye;
float3 Right = normalize(cross(VertexNormal, float3(0.0, 0.0, 1.0)));
float3 Ray = float3(dot(Inward, Right), Inward.z, max(-dot(Inward, VertexNormal), 0.05));
float3 Room = float3(UV1.x + 1.6, 2.55, 3.2 + 1.5 * Chance.x);
float3 Start = float3(UV0.x + 0.8, UV0.y + (UV1.y > 1.7 ? 0.05 : 0.9), 0.0);
float3 Wall = (step(0.0, Ray) * Room - Start) / (Ray + (step(0.0, Ray) * 2.0 - 1.0) * 1e-4);
float Far = min(min(max(Wall.x, 0.0), max(Wall.y, 0.0)), max(Wall.z, 0.0));
float3 Hit = Start + Ray * Far;
float3 Inner = lerp(float3(0.62, 0.56, 0.47), float3(0.50, 0.53, 0.55), Chance.y);
Inner = Hit.y < 0.03 ? float3(0.22, 0.13, 0.07) : Hit.y > Room.y - 0.03 ? float3(0.75, 0.74, 0.72) : Inner;
// A piece of furniture against the back wall.
Inner = Hit.z > Room.z - 0.03 && Hit.y < 0.9 + 0.8 * Chance.z && abs(Hit.x - Room.x * (0.3 + 0.4 * Chance.y)) < 0.7 ? Inner * float3(0.35, 0.27, 0.20) : Inner;
float Deep = exp(-0.55 * Hit.z);

// Curtains hang on both sides, or in front of all of it.
float Open = Chance.z < 0.25 ? 0.0 : 0.10 + 0.32 * frac(Chance.z * 7.1);
float Side = min(UV0.x, UV1.x - UV0.x) / max(UV1.x, 0.1);
float Fold = 0.82 + 0.18 * sin(UV0.x * 62.0 + 3.0 * sin(UV0.x * 9.0));
float Curtain = Side < 0.5 - Open || Open <= 0.0 ? 1.0 : 0.0;
float3 Cloth = lerp(float3(0.70, 0.68, 0.63), float3(0.52, 0.42, 0.30), step(0.8, Chance.x)) * Fold;

float Lit = step(Chance.y, 0.32) * smoothstep(0.35, 0.8, Night + 0.25 * (Chance.x - 0.5));
float3 Lamp = lerp(float3(1.0, 0.62, 0.30), float3(1.0, 0.82, 0.62), Chance.z) * (8.0 + 110.0 * Chance.x * Chance.x * Chance.x);
Emissive = Lit * Lamp * lerp(Inner * (0.5 + 0.5 * Deep), Cloth * 0.55, Curtain);
Roughness = 0.035 + 0.05 * Weather.x;
Specular = 1.0;
Metallic = 0.0;
return max(lerp(Inner * 0.16 * Deep, Cloth * 0.38, Curtain), 0.004);

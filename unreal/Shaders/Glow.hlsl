// Sparks and flames: light that something hot sends, added to the picture. Tint: thousands of cd/m²; Tint2: chance, age from 0 to 1, 1 for a flame.
float2 P = UV0 * 2.0 - 1.0;
// A spark burns at its head, and what the shutter has seen of its way trails behind.
float Streak = exp(-3.5 * P.y * P.y) * saturate(1.0 - P.y * P.y) * smoothstep(0.0, 0.65, UV0.x) * (1.0 - smoothstep(0.92, 1.0, UV0.x));
// A flame is a torn tongue: narrow at the pipe, ragged at its end.
float3x2 At = float3x2(P, UV0X * 2.0, UV0Y * 2.0);
float Torn = C.Look(Noise, NoiseSampler, C.Moved(C.Over(At, 3.1), float2(53.0, 17.0) * Tint2.x)).r;
float Wide = lerp(0.40, 0.85, UV0.x) * sqrt(max(1.0 - UV0.x * UV0.x, 0.0));
float Tongue = saturate(1.0 - abs(P.y) / max(Wide, 0.05)) * smoothstep(0.0, 0.08, UV0.x) * smoothstep(0.20 + 0.45 * UV0.x, 0.75 + 0.35 * UV0.x, Torn + 0.35);
return Tint.rgb * 1000.0 * lerp(Streak, Tongue * Tongue, saturate(Tint2.z));

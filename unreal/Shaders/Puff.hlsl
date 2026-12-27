// Smoke, spray or dust: a ball on a rectangle that faces the eye. Tint: colour of the matter, and how much of it lies on the way through the middle. Tint2: chance, age from 0 to 1, kind (0 smoke, 1 spray, 2 dust, 3 water thrown up by a car in the sea), metres across.
float2 P = UV0 * 2.0 - 1.0;
float Far = dot(P, P), Ball = saturate(1.0 - Far), Size = max(Tint2.w, 0.1), Spray = saturate(1.0 - abs(abs(Tint2.z - 2.0) - 1.0));

// Wisps: two sizes of cloud that slide over each other while the ball grows older. None looks like the next one.
float2 Seat = float2(37.0, 91.0) * Tint2.x, Drift = float2(0.05, -0.03) * Tint2.y;
float3x2 At = float3x2(P, UV0X * 2.0, UV0Y * 2.0);
float Wide = C.Look(Noise, NoiseSampler, C.Moved(C.Over(At, 5.6), Seat + Drift)).r;
float Fine = C.Look(Noise, NoiseSampler, C.Moved(C.Over(At, lerp(2.1, 1.3, Spray)), Seat.yx - 2.0 * Drift)).g;
float Wisp = 0.62 * Wide + 0.38 * Fine;
// Old smoke tears from the outside.
float Thick = pow(Ball, 1.35) * smoothstep(0.10 + 0.30 * Tint2.y, 0.75 + 0.15 * Tint2.y, Wisp + 0.42 * Ball);
Opacity = 1.0 - exp(-2.1 * Tint.a * Thick);

// No hard line where it meets the road or the car.
Opacity *= smoothstep(0.0, 0.32 * Size, Behind);

// Lit like the ball that it stands for, only softer: light goes through it.
Normal = normalize(float3(P * lerp(0.75, 0.45, Spray), sqrt(max(1.0 - Far, 0.0)) + 0.25));
return Tint.rgb * lerp(0.88, 1.06, Wisp);

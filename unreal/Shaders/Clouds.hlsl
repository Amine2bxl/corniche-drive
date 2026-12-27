// The low clouds, for the dome of the sky and for the shade that they throw. Metres; `P` is a place over the ground, already moved back by the wind, and a height above the base of the clouds.

/** Two patterns in a cube that repeats, every value from 0 to 1 equally often: x lumps, y soft. The slices of the cube lie side by side in one picture. */
float2 Volume(Texture2D Map, SamplerState Taps, float3 P)
{
	float3 Q = frac(P);
	float Level = Q.z * 64.0, Slice = min(floor(Level), 63.0);
	float2 Tile = float2(fmod(Slice, 8.0), floor(Slice / 8.0));
	float4 T = Map.SampleLevel(Taps, (Tile * 128.0 + 1.0 + Q.xy * 126.0) / 1024.0, 0.0);
	return lerp(T.xz, T.yw, Level - Slice);
}

/** Share of the sky under clouds around a place: they come in groups. */
float Gathered(Texture2D Noise, SamplerState Taps, float2 P, float Cover)
{
	float Wide = Noise.SampleLevel(Taps, P / 43000.0 + 0.37, 3.0).g;
	return Cover < 0.5 ? Cover * (0.4 + 1.2 * Wide) : 1.0 - (1.0 - Cover) * (1.6 - 1.2 * Wide);
}

/** How far inside a cloud a place is, without the small lumps: 0 at its skin, more towards the middle; below 0 outside. */
float Inside(Texture2D Billows, SamplerState Taps, float3 P, float Thick, float Here)
{
	float High = P.z / Thick;
	// Two looks at different angles, for the eye finds a pattern that comes back every eight kilometres. Their mean is spread again so that every value comes equally often.
	float Mean = 0.5 * (Volume(Billows, Taps, P / float3(8300.0, 8300.0, 11000.0)).y + Volume(Billows, Taps, float3(0.79 * P.x + 0.61 * P.y, 0.79 * P.y - 0.61 * P.x, P.z + 3000.0) / float3(6700.0, 6700.0, 9000.0)).y);
	float Soft = Mean < 0.5 ? 2.0 * Mean * Mean : 1.0 - 2.0 * (1.0 - Mean) * (1.0 - Mean);
	float Room = (Soft - 1.0 + Here) / 0.30;
	// Wide below, narrow above.
	return Room - 1.15 * High * High * High - 0.25 * High;
}

/** Water: 0 to 1. The base is flat, for all the air there reaches its dew point at the same height; above it lumps eat into the sides. */
float Water(Texture2D Billows, SamplerState Taps, float3 P, float Thick, float Inside, float Fine)
{
	float High = P.z / Thick, Lumps = Volume(Billows, Taps, P / 2300.0 + 0.17).x;
	if (Fine > 0.0) Lumps = lerp(Lumps, Volume(Billows, Taps, P / 610.0 + 0.41).x, 0.36 * Fine);
	return saturate((Inside - 0.62 * (1.0 - Lumps)) * 5.0) * smoothstep(0.0, 0.06, High - 0.05 * (1.0 - Lumps));
}

/** Share of the sun or of the moon that reaches a place: five looks at the clouds that stand on the way to it. */
float Shade(Texture2D Noise, SamplerState NoiseTaps, Texture2D Billows, SamplerState Taps, float3 Position, float3 Way, float4 Cover, float2 Drift)
{
	const float Low = 0.12;		// a sun on the horizon shines below them
	if (Cover.x <= 0.0) return 1.0;
	if (Cover.x >= 1.3) return 0.0;
	float Rise = 1.0 / max(Way.z, Low), Deep = 0.0;
	float2 At = Position.xy - Drift + Way.xy * (max(Cover.z - Position.z, 0.0) * Rise);
	float Here = Gathered(Noise, NoiseTaps, At, Cover.x);
	for (int k = 0; k < 5; ++k)
	{
		float High = 0.06 + 0.17 * k;
		float3 P = float3(At + Way.xy * (High * Cover.w * Rise), High * Cover.w);
		float Core = Inside(Billows, Taps, P, Cover.w, Here);
		if (Core > 0.0) Deep += Water(Billows, Taps, P, Cover.w, Core, 0.0);
	}
	return exp(-Deep * 0.17 * Cover.w * Rise * Cover.y) * smoothstep(1.3, 1.1, Cover.x);
}

/** Light that the lamps of Monaco, Nice and Menton throw up, on what floats above a place of the world: lux. */
float Towns(float2 P)
{
	float2 A = P - float2(2500.0, -100.0), B = P - float2(-10200.0, 3800.0), D = P - float2(9000.0, -4300.0);
	float3 Share = 1.0 / (1.0 + float3(dot(A, A) / 2.6e6, dot(B, B) / 2.2e7, dot(D, D) / 4.0e6));
	return dot(Share * sqrt(Share), float3(1.0, 0.5, 0.35));
}

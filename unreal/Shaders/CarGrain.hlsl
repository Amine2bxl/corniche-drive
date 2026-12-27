// Leather, suede, moulded plastic, rubber: the colour of the points and the grain of a scanned surface. Seats are quilted.
float3 N = normalize(VertexNormal) * Facing;
float3 Inner = C.Within(N, AxisX, AxisY, AxisZ);
float3 StepX = C.Within(PositionX, AxisX, AxisY, AxisZ), StepY = C.Within(PositionY, AxisX, AxisY, AxisZ);
float3 Arm;
float3 Bumped = C.Grained(NormalMap, NormalMapSampler, ArmMap, ArmMapSampler, Inner, Local, StepX, StepY, Metres, Depth, Arm);
float3 Colour = C.FromBytes(Paint.rgb);
float Groove = 0.0;
if (Quilt > 0.5 && abs(Inner.y) < 0.75)
{
	// Seams in the middle of the seats: 1 squares on their corner, 2 honeycomb.
	float2 Q = float2(Local.y, Inner.z > 0.72 ? Local.x : Local.z);
	float2 Way = 0.0;
	float Thread = 0.0;
	if (Quilt < 1.5)
	{
		float2 R = float2(Q.x + Q.y, Q.x - Q.y) * 23.0;
		float2 F = frac(R) - 0.5;
		float2 D = 0.5 - abs(F);
		Groove = smoothstep(0.10, 0.0, min(D.x, D.y));
		Thread = step(min(D.x, D.y), 0.043) * step(0.022, min(D.x, D.y)) * step(0.34, frac((D.x < D.y ? R.y : R.x) * 9.0));
		Way = (D.x < D.y ? sign(F.x) * float2(1.0, 1.0) : sign(F.y) * float2(1.0, -1.0)) * Groove * 0.42 + float2(F.x + F.y, F.x - F.y) * 0.22;
	}
	else
	{
		float2 R = Q * 25.0;
		float2 Pitch = float2(1.0, 1.7320508);
		float2 HA = R - Pitch * floor(R / Pitch) - 0.5 * Pitch;
		float2 RB = R - 0.5 * Pitch;
		float2 HB = RB - Pitch * floor(RB / Pitch) - 0.5 * Pitch;
		float2 G = dot(HA, HA) < dot(HB, HB) ? HA : HB;
		float2 AG = abs(G);
		float D = 0.5 - max(dot(AG, float2(0.5, 0.8660254)), AG.x);
		Groove = smoothstep(0.09, 0.0, D);
		Thread = step(D, 0.05) * step(0.018, D) * step(0.4, frac(atan2(G.y, G.x) * 6.0));
		Way = G / max(length(G), 0.001) * Groove * 0.45 + G * 0.24;
	}
	// Only where one sits and leans, not on the bolsters.
	float Middle = saturate((SeatHalf - abs(abs(Local.y) - SeatAt)) * 60.0) * saturate(1.7 - 420.0 * length(StepX));
	Groove *= Middle;
	Bumped = normalize(Bumped + (Inner.z > 0.72 ? float3(Way.y, Way.x, 0.0) : float3(0.0, Way.x, Way.y)) * Middle);
	Colour = lerp(Colour * (1.0 - 0.5 * Groove), Seam.rgb, Thread * Middle);
}
Roughness = saturate(UV1.x + RoughSpan * (Arm.g - 0.55));
Metallic = 0.0;
Specular = Shine;
Occlusion = Paint.a * lerp(1.0, Arm.r, 0.5) * (1.0 - 0.45 * Groove);
Colour *= lerp(1.0, Arm.r, 0.35);
// Tyres: dust on the tread, water when it rains.
if (Open > 0.5)
{
	float Tread = smoothstep(0.5, 0.75, max(abs(Inner.x), abs(Inner.z)));
	Colour = lerp(Colour, float3(0.075, 0.070, 0.062), Tread * 0.55 * Paint.a * (1.0 - Weather.x));
	Colour *= 1.0 - 0.45 * Weather.x;
	Roughness = lerp(Roughness, 0.30, 0.8 * Weather.x);
}
Normal = C.Without(Bumped, AxisX, AxisY, AxisZ);
return Colour;

// Light of the street lamps, added to the finished picture between the drawing of the scene and the lens: of all those that the engine has no light for, because they are too far or too many. Every place of the map knows
// the few lamps that reach it (Street.hlsl). Picture: what has been drawn so far; Matter, Bent, Rough, Metal, Gloss, Hollow: what the surfaces are made of. Lamps: metres up to which lamps are real lights, how much
// lamps are lit, then the mist: how much light it takes on a metre at the level of the sea, and how fast it thins out with the height.
float3 Sight = Eye - Position;
float Away = length(Sight);
if (Away > 12000.0) return Picture;
float3 N = normalize(Bent + float3(0.0, 0.0, 1e-4)), V = Sight / max(Away, 0.01);
// Walls take the light of the ground in front of them. What lies below the ground is in a tunnel, and only sees its lamps.
float2 Front = Position.xy + 1.5 * N.xy;
float Open = Position.z > C.LandAt(Land, Front) - 4.0 ? 1.0 : 0.0;
float Free = Land.SampleLevel(LandSampler, (Front - C.LampCorner()) / float2(8704.0, 5120.0), 0.0).b;

float3 Direct = 0.0, Around = 0.0, Mirror = 0.0;
int2 List = C.LampsAt(Lists, Position.xy);
for (int K = 0; K < List.x; ++K)
{
	FCorniche::FLamp L = C.Lamp(Lists, Position.xy, List.y + K);
	float3 Way = L.Place - Position;
	float Square = max(dot(Way, Way), 0.25);
	Way /= sqrt(Square);
	// The lights of a tunnel stop at its floor, five metres below them.
	float Lit = L.Always > 0.5 ? step(L.Place.z - 7.0, Position.z) : Lamps.y * Open * Free;
	float3 Light = L.Colour * (L.Candelas * C.LampEnd(L, Square) * (1.0 - C.LampReal(L, Eye, Lamps.x)) * Lit);
	Direct += Light * (C.LampCone(L, Way.z) * saturate(dot(N, Way)) / Square);
	// What the lit street sends back: weak, and from everywhere.
	Around += Light * (0.045 / (Square + 60.0));
}

// Lamps mirrored by wet roads: long streaks, whatever the distance. Glitter.hlsl draws those on the sea. The ray that leaves the surface reaches the height of the lamps somewhere; there, and at two places on the way, are those that count.
if (Rough < 0.6 && N.z > 0.5 && Open > 0.5 && Position.z > 0.25 && Lamps.y > 0.0)
{
	float3 Out = reflect(-V, N);
	float2 Ahead = normalize(Out.xy + float2(1e-5, 0.0));
	float3 Hits = clamp(8.5 * length(Out.xy) / max(Out.z, 0.01), 4.0, 240.0) * float3(0.17, 0.42, 1.0);
	float A2 = max(Rough * Rough * Rough * Rough, 0.00015), Highest = -1.0, Before = 2.0;
	float3 F0 = lerp(0.08 * Gloss.xxx, Matter, Metal);
	for (int H = 0; H < 3; ++H)
	{
		// The steepest thing on the way hides what is lower behind it.
		for (int S = 0; S < 4; ++S)
		{
			float Step = lerp(Before, Hits[H], (float(S) + 0.5) / 4.0);
			Highest = max(Highest, (C.LandAt(Land, Position.xy + Ahead * Step) - Position.z) / Step);
		}
		Before = Hits[H];
		float2 There = Position.xy + Ahead * Hits[H];
		int2 Those = C.LampsAt(Lists, There);
		for (int J = 0; J < Those.x; ++J)
		{
			FCorniche::FLamp L = C.Lamp(Lists, There, Those.y + J);
			float3 Way = L.Place - Position;
			float Square = max(dot(Way, Way), 1.0);
			// A lamp can stand near two of the three places: its shares add up to one.
			float3 Near;
			for (int M = 0; M < 3; ++M)
			{
				float2 Off = L.Place.xy - Position.xy - Ahead * Hits[M];
				float Part = saturate(1.0 - dot(Off, Off) / (L.Reach * L.Reach));
				Near[M] = Part * Part;
			}
			float Clear = smoothstep(-0.01, 0.03, Way.z / max(length(Way.xy), 0.1) - Highest) * (1.0 - L.Always) * L.Real;
			Way /= sqrt(Square);
			float3 F = F0 + (1.0 - F0) * pow(1.0 - saturate(dot(V, normalize(Way + V))), 5.0);
			float Candelas = L.Side + L.Candelas * C.LampCone(L, Way.z) * (1.0 - C.LampEnd(L, Square) * C.LampReal(L, Eye, Lamps.x));
			Mirror += L.Colour * F * (Candelas * Lamps.y * Clear * Near[H] / max(Near.x + Near.y + Near.z, 0.3) * C.Glint(N, V, Way, A2) / Square);
		}
	}
}

float Climb = (Position.z - Eye.z) * Lamps.w;
float Mist = Lamps.z * exp(-Eye.z * Lamps.w) * Away * (abs(Climb) < 0.001 ? 1.0 : (1.0 - exp(-clamp(Climb, -30.0, 30.0))) / Climb);
return Picture + exp(-Mist) * (Matter * (1.0 - Metal) / 3.14159 * (Direct + Around * Hollow) + Mirror);

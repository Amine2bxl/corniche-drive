// The lights of the streets, as Pipeline/corniche_world/lamps.py has listed them in the picture T_Lamps. Pasted in front of the materials that name it.

struct FLamp
{
	float3 Place;	// metres
	float3 Colour;
	float Candelas, Side;	// inside the cone; on all sides, on top of it
	float Outer, Inner;	// edges of the cone, cosines from straight down
	float Reach;	// metres
	float Real;	// 1 if the engine may have a light of its own there
	float Always;	// 1 if it shines by day
};

/** KINDS of lamps.py, in the same order. */
FLamp LampOf(int Kind)
{
	const float4 Strength[4] = { float4(1500.0, 160.0, 0.25, 0.77), float4(220.0, 0.0, -2.0, -2.0), float4(1800.0, 60.0, 0.175, 0.70), float4(14.0, 0.0, -2.0, -2.0) };
	const float4 Shine[4] = { float4(1.0, 0.83, 0.61, 34.0), float4(1.0, 0.75, 0.50, 17.0), float4(1.0, 0.90, 0.75, 20.0), float4(1.0, 0.90, 0.72, 6.0) };
	const float2 Use[4] = { float2(1.0, 0.0), float2(1.0, 0.0), float2(1.0, 1.0), float2(0.0, 0.0) };
	const int K = clamp(Kind, 0, 3);
	FLamp L;
	L.Place = 0.0;
	L.Colour = Shine[K].rgb;
	L.Candelas = Strength[K].x;
	L.Side = Strength[K].y;
	L.Outer = Strength[K].z;
	L.Inner = Strength[K].w;
	L.Reach = Shine[K].w;
	L.Real = Use[K].x;
	L.Always = Use[K].y;
	return L;
}

float2 LampCorner() { return float2(-4352.0, -2560.0); }

/** How many lights reach the cell of a place, and the number of the first one in the lists. */
int2 LampsAt(Texture2D Lists, float2 P)
{
	int2 Cell = int2(floor((P - LampCorner()) / 16.0));
	if (any(Cell < 0) || Cell.x >= 544 || Cell.y >= 320) return int2(0, 0);
	int4 T = int4(Lists.Load(int3(Cell, 0)) * 255.0 + 0.5);
	return int2(T.x, T.y * 65536 + T.z * 256 + T.w);
}

/** One light of the lists of the cell of a place. */
FLamp Lamp(Texture2D Lists, float2 P, int Number)
{
	int3 At = int3((2 * Number) % 544, 320 + (2 * Number) / 544, 0);
	int4 A = int4(Lists.Load(At) * 255.0 + 0.5), B = int4(Lists.Load(At + int3(1, 0, 0)) * 255.0 + 0.5);
	FLamp L = LampOf(A.w);
	float2 Middle = (floor((P - LampCorner()) / 16.0) + 0.5) * 16.0 + LampCorner();
	L.Place = float3(Middle + (float2(A.x + (A.y & 15) * 256, A.z + (A.y >> 4) * 256) - 2048.0) / 32.0, float(B.x * 256 + B.y) * 0.01 - 10.0);
	return L;
}

/** Share of the candelas that goes towards a place, as the engine computes it for its own lights. Cosine: of the angle from straight down. */
float LampCone(FLamp L, float Cosine)
{
	float S = saturate((Cosine - L.Outer) / max(L.Inner - L.Outer, 0.001));
	return L.Outer < -1.0 ? 1.0 : S * S;
}

/** The soft end of the reach, as the engine computes it. */
float LampEnd(FLamp L, float Square)
{
	float S = saturate(1.0 - Square * Square / (L.Reach * L.Reach * L.Reach * L.Reach));
	return S * S;
}

/** How much of a lamp the engine lights with a light of its own: all of it near the eye, nothing beyond `Reach`. The same as LampPool::weight. */
float LampReal(FLamp L, float3 Eye, float Reach) { return L.Real * (1.0 - smoothstep(0.72, 1.0, length(L.Place - Eye) / max(Reach, 0.01))); }

/** How much a surface mirrors of the light that comes from `Way`, for each unit of what it would mirror without losses: the same highlight as that of the lights of the engine. A2: square of the square of the roughness. */
float Glint(float3 N, float3 V, float3 Way, float A2)
{
	float NL = saturate(dot(N, Way)), NV = max(dot(N, V), 0.01), NH = saturate(dot(N, normalize(Way + V))), Bottom = NH * NH * (A2 - 1.0) + 1.0;
	return A2 / (3.14159 * Bottom * Bottom) * NL * 0.5 / max(NL * sqrt(NV * NV * (1.0 - A2) + A2) + NV * sqrt(NL * NL * (1.0 - A2) + A2), 1e-4);
}

/** T_LampLand: height of the ground and of the houses around a place. */
float LandAt(Texture2D Land, float2 P)
{
	int2 At = clamp(int2((P - LampCorner()) / float2(4.25, 5.0)), int2(0, 0), int2(2047, 1023));
	int2 T = int2(Land.Load(int3(At, 0)).rg * 255.0 + 0.5);
	return float(T.x * 256 + T.y) * 0.02 - 10.0;
}

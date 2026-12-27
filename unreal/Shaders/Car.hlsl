// Helpers of the cars, pasted after Common.hlsl. Places on a car are metres in the axes of its mesh: x forwards, y to the right, z up.

/** A direction of the world in the axes of the mesh, and back. */
float3 Within(float3 World, float3 X, float3 Y, float3 Z) { return float3(dot(World, X), dot(World, Y), dot(World, Z)); }
float3 Without(float3 Inner, float3 X, float3 Y, float3 Z) { return normalize(Inner.x * X + Inner.y * Y + Inner.z * Z); }

/** The side of a body that a surface faces, as a flat map: place with its steps, and the directions in which it runs. */
struct FSide
{
	float3x2 At;
	float3 U;
	float3 V;
};

FSide Side(float3 Axis, float3 P, float3 PX, float3 PY)
{
	FSide S;
	bool Top = Axis.z > max(Axis.x, Axis.y);
	S.U = Top || Axis.y >= Axis.x ? float3(1.0, 0.0, 0.0) : float3(0.0, 1.0, 0.0);
	S.V = Top ? float3(0.0, 1.0, 0.0) : float3(0.0, 0.0, 1.0);
	S.At = float3x2(dot(P, S.U), dot(P, S.V), dot(PX, S.U), dot(PX, S.V), dot(PY, S.U), dot(PY, S.V));
	return S;
}

float PixelSize(float3x2 At) { return max(length(At[1]), length(At[2])); }

/** Flakes of metal under a lacquer: tilt (x, y) and brightness (z) of the one that lies here, -1 to 1. From afar many share a pixel: they grow together and their sparkle fades. */
float3 Flakes(float3x2 At, float Size)
{
	float Level = max(log2(PixelSize(At) * 1.5 / Size), 0.0);
	float Step = floor(Level);
	float3 Near = Hash3(floor(At[0] / (Size * exp2(Step))) + 37.0 * Step) * 2.0 - 1.0;
	float3 Next = Hash3(floor(At[0] / (Size * exp2(Step + 1.0))) + 37.0 * (Step + 1.0)) * 2.0 - 1.0;
	return lerp(Near, Next * 0.5, Level - Step) * exp2(-Step);
}

/** Rain on a smooth surface: slope of the water in the plane of the map (x, y), share of the surface under it (z). Down: the way it runs, as long as the surface is steep. */
float3 Drops(float3x2 At, float2 Down, float Time, float Wet, float Rain)
{
	float Pixel = PixelSize(At);
	float3 Out = 0.0;
	for (int Layer = 0; Layer < 3; ++Layer)
	{
		// Three sizes, each on a grid turned its own way, so that no rows show.
		float Size = Layer == 0 ? 0.0200 : Layer == 1 ? 0.0108 : 0.0062;
		float2 Lean = Layer == 0 ? float2(0.8253, 0.5646) : Layer == 1 ? float2(0.9394, -0.3429) : float2(0.3624, 0.9320);
		float2 Q = float2(dot(At[0], Lean), dot(At[0], float2(-Lean.y, Lean.x))) / Size + Layer * 31.7;
		float2 Cell = floor(Q);
		float Turn = Time * 0.11 * saturate(Rain * 4.0) + Hash(Cell + 5.1);
		float3 Chance = Hash3(Cell + floor(Turn) * 13.0);
		float Radius = (0.12 + 0.26 * Chance.z * Chance.z) * smoothstep(0.0, 0.12, frac(Turn)) * step(Hash(Cell + 71.3), 0.15 + 0.55 * Wet);
		float2 From = (Q - Cell - 0.5 - (0.48 - Radius) * (Chance.xy * 2.0 - 1.0)) / max(Radius, 0.001);
		float Far = dot(From, From);
		float Shown = saturate(1.6 - 1.6 * Pixel / (Size * 0.35)) * step(Far, 1.0);
		Out += float3((From.x * Lean + From.y * float2(-Lean.y, Lean.x)) * (0.55 + 0.45 * Far), 1.0) * Shown * (1.0 - Out.z);
	}
	// Some run down in jerks and leave small ones behind.
	float Steep = length(Down);
	if (Steep > 0.35)
	{
		float2 Way = abs(Down.x) > abs(Down.y) ? float2(sign(Down.x), 0.0) : float2(0.0, sign(Down.y));
		float2 Q = float2(dot(At[0], float2(-Way.y, Way.x)) / 0.028, dot(At[0], Way) / 0.170);
		float Lane = floor(Q.x);
		float3 Chance = Hash3(float2(Lane, 3.7));
		float Run = Time * (0.35 + 0.9 * Chance.x) * saturate(Rain * 5.0);
		Q.y -= Run + 0.10 * sin(6.2832 * Run) + Chance.y;
		float Row = floor(Q.y);
		Chance = Hash3(float2(Lane, Row));
		float2 From = float2(Q.x - Lane - 0.5 - 0.5 * (Chance.x - 0.5) - 0.10 * sin(Q.y * 9.0 + 6.0 * Chance.z), Q.y - Row - 0.8);
		float Head = length(From * float2(0.028, 0.170)) / 0.0042;
		float Tail = abs(From.x) * 0.028 / 0.0016;
		float There = step(Chance.y, 0.15 + 0.5 * Rain) * saturate(1.6 - 1.6 * Pixel / 0.0035);
		float Trail = step(From.y, 0.0) * step(-0.7, From.y) * step(Tail, 1.0) * There * (1.0 + From.y);
		float2 Across = float2(-Way.y, Way.x);
		float2 Slope = Head < 1.0 ? (Across * From.x * 0.028 + Way * From.y * 0.170) / 0.0042 : Across * sign(From.x) * Tail * 0.6;
		float Share = max(step(Head, 1.0) * There, Trail);
		Out = lerp(Out, float3(Slope, 1.0), Share);
	}
	return Out;
}

/** The way water runs on a surface, in the plane of its map. N points outwards, in the axes of the mesh. */
float2 Runoff(FSide S, float3 N) { float3 Down = N * N.z - float3(0.0, 0.0, 1.0); return float2(dot(Down, S.U), dot(Down, S.V)); }

/** How dents turn a surface: the same sum as in Dents.hlsl, derived. Places and pushes in metres, radius in w. The fourth value says how much the metal is folded here, 0 to 1. */
float4 Bent(float3 N, float3 P, float4 Places[12], float4 Pushes[12])
{
	float3 Out = N;
	float Folded = 0.0;
	for (int K = 0; K < 12; ++K)
	{
		float3 From = P - Places[K].xyz;
		float Radius = max(Places[K].w, 0.001);
		float Rest = 1.0 - dot(From, From) / (Radius * Radius);
		if (Rest > 0.0)
		{
			float3 Slope = (4.0 * Rest / (Radius * Radius)) * From;
			Out += dot(Pushes[K].xyz, N) * Slope;
			Folded += length(Pushes[K].xyz) * (2.0 * length(Slope) + 2.5 * Rest * Rest);
		}
	}
	return float4(normalize(Out), saturate(Folded));
}

/** Soft hills with their slope (y, z). */
float3 Hills(float2 P)
{
	float2 Cell = floor(P), F = P - Cell;
	float2 U = F * F * F * (F * (F * 6.0 - 15.0) + 10.0), D = 30.0 * F * F * (F * (F - 2.0) + 1.0);
	float A = Hash(Cell), B = Hash(Cell + float2(1.0, 0.0)), E = Hash(Cell + float2(0.0, 1.0)), G = Hash(Cell + 1.0);
	float K = A - B - E + G;
	return float3(A + (B - A) * U.x + (E - A) * U.y + K * U.x * U.y, D * (float2(B - A, E - A) + K * U.yx));
}

/** Crushed sheet metal: smooth pieces that meet in sharp folds. Slope (x, y) and how close the next fold is (z, 1 on it). P in metres. */
float3 Folds(float2 P)
{
	float3 Out = 0.0;
	float Size = 0.21, Weight = 1.0;
	float2 Lean = float2(0.8253, 0.5646);
	for (int K = 0; K < 3; ++K)
	{
		float2 Across = float2(-Lean.y, Lean.x);
		float3 H = Hills(float2(dot(P, Lean), 1.7 * dot(P, Across)) / Size + 17.3 * K);
		Out.xy += (H.x > 0.5 ? -1.0 : 1.0) * (H.y * Lean + 1.7 * H.z * Across) * Weight;
		Out.z = max(Out.z, 1.0 - abs(2.0 * H.x - 1.0) * (1.0 + 0.6 * K));
		Size *= 0.46;
		Weight *= 0.55;
		Lean = float2(0.3624 * Lean.x - 0.9320 * Lean.y, 0.9320 * Lean.x + 0.3624 * Lean.y);
	}
	return Out;
}

/** The grain of a texture on a body without coordinates of its own, laid on from the two sides it faces most. Gives the normal; Arm takes the masks. */
float3 Grained(Texture2D NormalMap, SamplerState NormalTaps, Texture2D ArmMap, SamplerState ArmTaps, float3 N, float3 P, float3 PX, float3 PY, float Metres, float Depth, out float3 Arm)
{
	float3 Axis = abs(N);
	float3 Axis2 = Axis.x > max(Axis.y, Axis.z) ? float3(0.0, Axis.y, Axis.z) : Axis.y >= Axis.z ? float3(Axis.x, 0.0, Axis.z) : float3(Axis.x, Axis.y, 0.0);
	FSide A = Side(Axis, P, PX, PY);
	FSide B = Side(Axis2, P, PX, PY);
	float Second = max(Axis2.x, max(Axis2.y, Axis2.z)) / max(max(Axis.x, max(Axis.y, Axis.z)), 0.001);
	float Share = 0.5 * smoothstep(0.55, 1.0, Second);
	float3x2 AtA = Over(A.At, Metres), AtB = Over(B.At, Metres);
	float2 First = Look(NormalMap, NormalTaps, AtA).xy * 2.0 - 1.0;
	float2 Other = Look(NormalMap, NormalTaps, AtB).xy * 2.0 - 1.0;
	Arm = lerp(Look(ArmMap, ArmTaps, AtA).rgb, Look(ArmMap, ArmTaps, AtB).rgb, Share);
	return normalize(N + Depth * lerp(A.U * First.x + A.V * First.y, B.U * Other.x + B.V * Other.y, Share));
}

/** Cover of a sign of the instruments: `Wide` cells of the picture of distances from the one called Cell on (see corniche_cars/pictures.py). P from the middle of the sign, in cells; Pixel: what a pixel covers, in cells. */
float Sign(Texture2D Map, SamplerState Taps, float Cell, float Wide, float2 P, float Pixel)
{
	float2 In = float2(P.x + 0.5 * Wide, 0.5 - P.y);
	if (Cell < 0.0 || any(In < 0.0) || In.x > Wide || In.y > 1.0) return 0.0;
	float2 At = (float2(fmod(Cell, 8.0), floor(Cell / 8.0)) + clamp(In, 0.01, float2(Wide, 1.0) - 0.01)) / float2(8.0, 4.0);
	float Far = (Map.SampleLevel(Taps, At, max(log2(Pixel * 64.0), 0.0)).r - 0.5) * 0.25;
	return saturate(Far / max(Pixel, 0.002) + 0.5);
}

/** The digit of a whole number that covers a place; P moves to the middle of that digit. Advance: from one digit to the next, in cells. */
float Digit(inout float2 P, float Value, float Advance)
{
	float Count = 1.0 + step(9.5, Value) + step(99.5, Value) + step(999.5, Value);
	float Index = clamp(floor(P.x / Advance + 0.5 * Count), 0.0, Count - 1.0);
	P.x -= (Index + 0.5 - 0.5 * Count) * Advance;
	return fmod(floor(Value / pow(10.0, Count - 1.0 - Index) + 0.001), 10.0);
}

/** Cover of a whole number, Height metres high. */
float Written(Texture2D Map, SamplerState Taps, float2 P, float Value, float Height, float Pixel)
{
	float Size = Height * 1.39;
	P /= Size;
	float Cell = Digit(P, Value, 0.62);
	return abs(P.x) > 0.31 ? 0.0 : Sign(Map, Taps, Cell, 1.0, P, Pixel / Size);
}

/** Cover of a line with soft edges. */
float Line(float Distance, float HalfWidth, float Pixel) { return saturate((HalfWidth - abs(Distance)) / max(Pixel, 0.00001) + 0.5); }

/** A round scale: X = how far along it this place lies, 0 at its start and 1 at its end, beyond both outside; Y = distance to its middle. Sweep in radians, the gap below. */
float2 Around(float2 P, float Sweep) { return float2(atan2(P.x, P.y) / Sweep + 0.5, length(P)); }

/** Marks of a scale of `Count` parts, longer ones every `Each`. */
float Marks(float2 S, float Radius, float Sweep, float Count, float Each, float Long, float Pixel)
{
	float Near = clamp(round(S.x * Count), 0.0, Count);
	bool Big = fmod(Near + 0.5, Each) < 1.0;
	float Length = Big ? Long : 0.55 * Long;
	return Line((S.x - Near / Count) * Sweep * S.y, Big ? 0.00042 : 0.00024, Pixel) * Line(S.y - Radius + 0.5 * Length, 0.5 * Length, Pixel) * (Big ? 1.0 : 0.6);
}

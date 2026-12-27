// Carbon fibre: a twill of threads under a lacquer, gloss or matt.
float3 N = normalize(VertexNormal) * Facing;
float3 Inner = C.Within(N, AxisX, AxisY, AxisZ);
float Folded = 0.0;
if (Signals2.w > 0.5)
{
	float4 Dent = C.Bent(Inner, Local, Places, Pushes);
	Inner = Dent.xyz;
	Folded = Dent.w;
}
float3 StepX = C.Within(PositionX, AxisX, AxisY, AxisZ), StepY = C.Within(PositionY, AxisX, AxisY, AxisZ);
FCorniche::FSide S = C.Side(abs(Inner), Local, StepX, StepY);
float Torn = 0.0;
if (Folded > 0.02)
{
	// Carbon does not fold, it breaks: dull white edges.
	float3 Fold = C.Folds(S.At[0]);
	Inner = normalize(Inner + (S.U * Fold.x + S.V * Fold.y) * 0.25 * Folded);
	Torn = smoothstep(0.970, 0.995, Fold.z) * smoothstep(0.40, 0.70, Folded);
}

// Two over, two under, moved by one from row to row: the diagonals of a twill.
float2 Q = S.At[0] / Thread;
float2 Cell = floor(Q);
float Warp = step(fmod(Cell.x + Cell.y + 4096.0 * 4.0, 4.0), 1.5);
float2 Across = frac(Q) * 2.0 - 1.0;
float Seen = saturate(1.8 - 2.2 * C.PixelSize(S.At) / Thread);
float2 Lean = Warp > 0.5 ? float2(0.34 * Across.x, 0.10) : float2(0.10, 0.34 * Across.y);
float3 Below = normalize(Inner + (S.U * Lean.x + S.V * Lean.y) * Seen);
float Fibre = C.Hash(floor(float2(Warp > 0.5 ? Q.x * 9.0 : Q.y * 9.0, Warp * 7.0 + Cell.x + Cell.y * 3.0)));
float3 Colour = lerp(0.030, lerp(0.020, 0.044, Warp) * (0.85 + 0.3 * Fibre) * (1.0 - 0.45 * pow(max(abs(Across.x), abs(Across.y)), 6.0)), Seen);

float4 Cloud = C.Look(Noise, NoiseSampler, C.Over(S.At, 0.83));
float Grime = Dust * saturate(smoothstep(0.7, 0.1, Local.z) * (0.5 + Cloud.r) - 0.1) * (1.0 - 0.75 * Weather.x) * Open;
Colour = lerp(Colour, float3(0.23, 0.205, 0.17), Grime);
Metallic = 0.35 * (1.0 - Grime);
Roughness = lerp(0.36, 0.85, Grime);
Specular = 0.5;
Coat = Lacquer * (1.0 - 0.85 * Grime);
CoatRough = LacquerRough;
float2 Slope = (C.Look(Noise, NoiseSampler, C.Over(S.At, 0.021)).rg - 0.5) * 0.007;
if (Weather.x * Open > 0.02)
{
	float3 Water = C.Drops(S.At, C.Runoff(S, Inner), Time, Weather.x, Weather.y + Weather.z);
	Slope += Water.xy * 0.75;
	Coat = max(Coat, Water.z);
	CoatRough = lerp(CoatRough, 0.02, Water.z);
}
Colour = lerp(Colour, 0.13, Torn);
Roughness = lerp(Roughness, 0.8, Torn);
Coat *= 1.0 - Torn;
Normal = C.Without(Inner + S.U * Slope.x + S.V * Slope.y, AxisX, AxisY, AxisZ);
Under = C.Without(Below, AxisX, AxisY, AxisZ);
Occlusion = Paint.a;
return Colour;

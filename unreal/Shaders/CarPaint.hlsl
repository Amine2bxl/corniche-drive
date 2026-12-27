// Car paint: colour, metal flakes and pearl under a lacquer. Normal is that of the lacquer, Under that of the paint; both in the world.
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
	// Sheet metal folds; along the sharpest folds the paint comes off, and where something scraped along.
	float3 Fold = C.Folds(S.At[0]);
	Inner = normalize(Inner + (S.U * Fold.x + S.V * Fold.y) * 0.42 * Folded);
	float Scrape = C.Look(Noise, NoiseSampler, C.Over(S.At, float2(1.10, 0.16))).b;
	Torn = saturate(smoothstep(0.965, 0.995, Fold.z) * smoothstep(0.50, 0.80, Folded) + smoothstep(1.32, 1.42, Folded * 0.62 + Scrape));
}
float Look = saturate(dot(N, ToEye));

// Parts have a colour of their own in their points; the body takes that of the material.
float3 Colour = lerp(lerp(Tone.rgb, Pearl.rgb, PearlShare * pow(1.0 - Look, 1.6)), C.FromBytes(Paint.rgb), Parts);
Metallic = lerp(Metal, UV1.y, Parts);
Roughness = lerp(Rough, UV1.x, Parts);
Specular = 0.5;
Coat = Lacquer;
CoatRough = LacquerRough;
float3 Below = Inner;
if (Flake > 0.0)
{
	float3 Spark = C.Flakes(S.At, 0.00045);
	Below = normalize(Inner + (S.U * Spark.x + S.V * Spark.y) * 0.32 * Flake);
	Colour *= 1.0 + 0.55 * Flake * Spark.z;
}
// The surface of sprayed lacquer is never quite flat.
float2 Peel = (C.Look(Noise, NoiseSampler, C.Over(S.At, 0.021)).rg - 0.5) * 0.007 * Lacquer;

// Dust from the road, thicker on the sills and behind the wheels.
float4 Cloud = C.Look(Noise, NoiseSampler, C.Over(S.At, 0.83));
float Grime = Dust * saturate((0.10 + 1.1 * smoothstep(0.75, 0.12, Local.z)) * (0.55 + 0.9 * Cloud.r) + 0.4 * (1.0 - Paint.a) - 0.08) * (1.0 - 0.75 * Weather.x);
Colour = lerp(Colour, float3(0.23, 0.205, 0.17), Grime);
Metallic *= 1.0 - Grime;
Coat *= 1.0 - 0.85 * Grime;
Roughness = lerp(Roughness, 0.85, Grime);

float2 Slope = Peel;
if (Weather.x * Open > 0.02)
{
	float3 Water = C.Drops(S.At, C.Runoff(S, Inner), Time, Weather.x, Weather.y + Weather.z);
	Slope += Water.xy * 0.75;
	Coat = max(Coat, Water.z);
	CoatRough = lerp(CoatRough, 0.02, Water.z);
	Colour *= 1.0 - 0.12 * Water.z - 0.10 * Weather.x * (1.0 - Coat);
}
Colour = lerp(Colour, float3(0.16, 0.16, 0.165), Torn);
Metallic = lerp(Metallic, 0.7, Torn);
Roughness = lerp(Roughness, 0.45, Torn);
Coat *= 1.0 - Torn;
// Behind a panel there is primer, not paint.
float Back = step(Facing, 0.0) * Open;
Colour = lerp(Colour, 0.02, Back);
Coat *= 1.0 - Back;
Metallic *= 1.0 - Back;
Roughness = lerp(Roughness, 0.8, Back);

Normal = C.Without(Inner + S.U * Slope.x + S.V * Slope.y, AxisX, AxisY, AxisZ);
Under = C.Without(Below, AxisX, AxisY, AxisZ);
Occlusion = Paint.a;
return saturate(Colour);

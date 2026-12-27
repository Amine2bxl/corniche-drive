// Windows and covers of lamps: thin tinted glass, seen from both sides. The colour of the points is what passes through; what the glass itself shows is dust and water.
float3 N = normalize(VertexNormal) * Facing;
float3 Inner = C.Within(N, AxisX, AxisY, AxisZ);
float3 StepX = C.Within(PositionX, AxisX, AxisY, AxisZ), StepY = C.Within(PositionY, AxisX, AxisY, AxisZ);
FCorniche::FSide S = C.Side(abs(Inner), Local, StepX, StepY);
float4 Cloud = C.Look(Noise, NoiseSampler, C.Over(S.At, 0.61));
float Veil = 0.012 + 0.03 * Cloud.r * Cloud.g * (1.0 - Weather.x);
Transmit = C.FromBytes(Paint.rgb);
Roughness = 0.02;
Metallic = 0.0;
Specular = 0.5;
float2 Slope = 0.0;
if (Weather.x > 0.02)
{
	// The water lies outside: from the inside its slopes are those of the outer face.
	float3 Water = C.Drops(S.At, C.Runoff(S, Inner * Facing), Time, Weather.x, Weather.y + Weather.z);
	Slope = Water.xy * 0.8 * Facing;
	Transmit *= 1.0 - Water.z * (0.10 + 0.45 * dot(Water.xy, Water.xy));
	Veil += 0.05 * Water.z;
}
Opacity = Veil;
Normal = C.Without(Inner + S.U * Slope.x + S.V * Slope.y, AxisX, AxisY, AxisZ);
return float3(0.30, 0.29, 0.27);

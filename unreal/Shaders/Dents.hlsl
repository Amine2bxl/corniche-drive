// Dents push the points of the body: the same sum as DamageModel::displacement in the simulation. World position offset, centimetres.
float3 Sum = 0.0;
for (int K = 0; K < 12; ++K)
{
	float3 From = Local - Places[K].xyz;
	float Radius = max(Places[K].w, 0.001);
	float Rest = saturate(1.0 - dot(From, From) / (Radius * Radius));
	Sum += Pushes[K].xyz * Rest * Rest;
}
Sum *= min(1.0, 0.40 / max(length(Sum), 0.0001)) * Signals2.w * 100.0;
return Sum.x * AxisX + Sum.y * AxisY + Sum.z * AxisZ;

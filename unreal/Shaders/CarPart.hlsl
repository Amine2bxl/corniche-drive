// Hard parts without lacquer: metal, plastic, lamps, brake discs. Colour in the points; UV1 = roughness, then metal (0 to 1) or, from 2 on, the lamp that shines here: see table.py.
float3 N = normalize(VertexNormal) * Facing;
float3 Inner = C.Within(N, AxisX, AxisY, AxisZ);
if (Signals2.w > 0.5) Inner = C.Bent(Inner, Local, Places, Pushes).xyz;
float3 StepX = C.Within(PositionX, AxisX, AxisY, AxisZ), StepY = C.Within(PositionY, AxisX, AxisY, AxisZ);
float3 Colour = C.FromBytes(Paint.rgb);
float Kind = floor(UV1.y + 0.5);
float Lamp = step(1.5, Kind);
Metallic = lerp(UV1.y, 0.0, Lamp);
Roughness = UV1.x;
Specular = 0.5;
Occlusion = Paint.a;
Emissive = 0.0;
if (Lamp > 0.5)
{
	float Side = Local.y > 0.0 ? Signals.z : Signals.y;
	float Power = Kind < 2.5 ? 90000.0 * Signals.x : Kind < 3.5 ? 16000.0 * Side : Kind < 4.5 ? 2600.0 * Signals.w : Kind < 5.5 ? 15000.0 * Signals2.x : Kind < 6.5 ? 9000.0 * Signals2.y : Kind < 7.5 ? 26000.0 * Signals2.z : 0.0;
	if (Kind > 7.5 && Kind < 8.5)
	{
		// A brake disc: turned in rings, polished by the pads, red from 480 degrees on. Signals.x is its temperature.
		float Far = length(Local.xz);
		float Ring = C.Hash(float2(floor(Far / 0.0011), 7.0)) - 0.5;
		Inner = normalize(Inner + float3(Local.x, 0.0, Local.z) / max(Far, 0.01) * Ring * 0.10 * saturate(1.5 - 1200.0 * length(StepX)));
		Metallic = 0.9;
		Colour *= 1.0 + 0.5 * Ring;
		float Heat = max(Signals.x - 480.0, 0.0) / 520.0;
		Emissive = float3(1.0, 0.015 + 0.22 * Heat * Heat, 0.003 + 0.03 * Heat * Heat * Heat) * 2600.0 * Heat * Heat * Heat;
	}
	else if (Kind > 8.5) Emissive = Colour * lerp(0.0, 14.0, smoothstep(0.2, 0.7, Weather.w));
	else
	{
		// Unlit, the glass of a lamp is only a pale shade of its colour.
		Emissive = Colour * Power;
		Colour = lerp(0.35, Colour, 0.45) * 0.8;
	}
}
float2 Slope = 0.0;
FCorniche::FSide S = C.Side(abs(Inner), Local, StepX, StepY);
if (Weather.x * Open > 0.02 && Roughness < 0.5)
{
	float3 Water = C.Drops(S.At, C.Runoff(S, Inner), Time, Weather.x, Weather.y + Weather.z);
	Slope = Water.xy * 0.6;
	Roughness = lerp(Roughness, 0.04, Water.z);
}
else Roughness = lerp(Roughness, 0.25 + 0.3 * Roughness, 0.7 * Weather.x * Open);
Normal = C.Without(Inner + S.U * Slope.x + S.V * Slope.y, AxisX, AxisY, AxisZ);
return Colour;

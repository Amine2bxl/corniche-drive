// The dome of the sky: air, sun, moon and stars, high ice clouds, and low clouds that are walked through step by step. Unlit: what comes out is light, in candelas per square metre.
// SunWay, MoonWay: towards them; SunWay.w: strength of both lights in the scene against the truth; MoonWay.w: light of a full disc of the moon. SunHigh, SunLow: light of the sun at the height of the ice clouds and of the low ones, lux; SunHigh.w: ice in the sky, 0 to 1; SunLow.w: share of the sunlight that gets under the clouds, over the whole country.
// MoonUp: north of the moon; MoonUp.w: moonlight, lux. Pole, Spring: axes of the stars; Spring.w: haze, 1 in the purest air. Drift: how far the wind has carried the low clouds and the high ones, metres.
// Cover: share of the sky under low clouds, water in them (1/m), height of their base above the sea, greatest thickness.
const float Earth = 6360000.0;
Air /= SunWay.w;
Around /= SunWay.w;
Disk /= SunWay.w;
float3 Way = -ToEye;
float Pixel = max(length(cross(PositionX, Way)) / 200000.0, 1e-5);
float Up = Way.z, Flat = 1.0 - Up * Up;

// Way to a height above the sea, on a round Earth.
float Slope = (Earth + Eye.z) * Up;
float RoomLow = max(Cover.z - Eye.z, 10.0), RoomTop = RoomLow + Cover.w, RoomIce = 9000.0 - Eye.z;
float Twice = 2.0 * (Earth + Eye.z);
float ToLow = RoomLow * (Twice + RoomLow) / (Slope + sqrt(Slope * Slope + RoomLow * (Twice + RoomLow)));
float ToTop = RoomTop * (Twice + RoomTop) / (Slope + sqrt(Slope * Slope + RoomTop * (Twice + RoomTop)));
float ToIce = RoomIce * (Twice + RoomIce) / (Slope + sqrt(Slope * Slope + RoomIce * (Twice + RoomIce)));

// Air between the eye and a height, seen through at that slant: what it takes, and the part of all the light of the air that comes from there.
const float3 Blue = float3(5.8, 13.6, 33.1) * 1e-6;
float Dust = 4.4e-6 * Spring.w;
float Mass = 1.0 / (max(Up, 0.0) + 0.50572 * pow(max(degrees(asin(clamp(Up, 0.0, 1.0))), 0.0) + 6.07995, -1.6364));
float3 Whole = 1.0 - exp(-(Blue * 8000.0 + Dust * 1200.0) * Mass);
float3 AirLow = (Blue * 8000.0 * (1.0 - exp(-RoomLow / 8000.0)) + Dust * 1200.0 * (1.0 - exp(-RoomLow / 1200.0))) * (ToLow / RoomLow);
float3 AirIce = (Blue * 8000.0 * (1.0 - exp(-RoomIce / 8000.0)) + Dust * 1200.0) * (ToIce / RoomIce);
float3 BeforeLow = saturate((1.0 - exp(-AirLow)) / Whole), BeforeIce = saturate((1.0 - exp(-AirIce)) / Whole);

// Behind everything: sun, moon, stars.
float3 Light = 0.0;
float Clear = exp(-0.21 * Mass);		// a star near the horizon is dim
{
	float3 Star = float3(dot(Way, Spring.xyz), dot(Way, normalize(cross(Spring.xyz, Pole.xyz))), dot(Way, Pole.xyz));		// the axes of the engine are left-handed
	float3 Fold = Star / (abs(Star.x) + abs(Star.y) + abs(Star.z));
	float2 Map = Fold.z < 0.0 ? (1.0 - abs(Fold.yx)) * (step(0.0, Fold.xy) * 2.0 - 1.0) : Fold.xy;
	float2 Cell = min(floor((Map * 0.5 + 0.5) * 512.0), 511.0);
	float4 One = Stars.Load(int3(int2(Cell), 0));
	if (One.b > 0.0 && Up > -0.01)
	{
		float2 At = (Cell + One.rg) / 512.0 * 2.0 - 1.0;
		float3 Its = float3(At, 1.0 - abs(At.x) - abs(At.y));
		if (Its.z < 0.0) Its.xy = (1.0 - abs(Its.yx)) * (step(0.0, Its.xy) * 2.0 - 1.0);
		Its = normalize(Its) - Star;
		float Wide = max(0.6 * Pixel, 0.00018), Lux = 2.54e-5 * pow(10.0, -0.4 * (6.6 - 8.1 * One.b));		// ten times the truth, as moonlight: see kNightEye in Sky.h
		float Twinkle = 1.0 + 0.45 * saturate(0.1 * Mass) * sin(Time * (17.0 + 23.0 * One.r) + 40.0 * One.g);
		float3 Tint = lerp(float3(0.72, 0.86, 1.35), float3(1.35, 0.92, 0.42), saturate(One.a * 1.15));
		Light += Tint * (Lux * Twinkle * Clear * exp(-0.5 * dot(Its, Its) / (Wide * Wide)) / (6.2832 * Wide * Wide));
	}
}
{
	float3 Off = (Way - MoonWay.xyz * dot(Way, MoonWay.xyz)) / 0.00452;		// from the middle of its disc, in radii
	float Rim = length(Off), Edge = Pixel / 0.00452;
	if (Rim < 1.0 + Edge && dot(Way, MoonWay.xyz) > 0.0)
	{
		float3 Right = normalize(cross(MoonUp.xyz, MoonWay.xyz)), High = cross(MoonWay.xyz, Right);
		float2 Disc = float2(dot(Off, Right), dot(Off, High));
		float Deep = sqrt(saturate(1.0 - Rim * Rim));
		float3 Out = Off - MoonWay.xyz * Deep;
		float Lit = dot(normalize(Out), SunWay.xyz);
		// Dust sends light back the way it came: the full moon is as bright at its rim as in its middle.
		float Shine = 2.0 * saturate(Lit) / max(saturate(Lit) + Deep, 0.02) * MoonMap.SampleLevel(MoonMapSampler, float2(0.5 + 0.5 * Disc.x, 0.5 - 0.5 * Disc.y), 0.0).r * 1.45;
		Light += float3(1.0, 0.95, 0.87) * (MoonWay.w * (Shine + 0.00015) * saturate((1.0 - Rim) / Edge + 0.5) * Clear);
	}
}
Light += Disk;

// Light of the towns, caught by the air above them: two looks, at the height of the haze and well above it.
float3 Lamps = float3(1.0, 0.79, 0.55) * Weather.w;
if (Weather.w > 0.0)
{
	float Out = Mass * (1.0 - exp(-0.06 * Mass)) / (0.06 * Mass);
	Light += Lamps * (0.030 * Out * (C.Towns(Eye.xy + Way.xy * 500.0 * Mass) + 0.8 * C.Towns(Eye.xy + Way.xy * 2600.0 * Mass)));
}

// The strongest light above the clouds, and how clouds send it on: mostly forwards.
bool Day = SunLow.g > MoonUp.w;
float3 KeyWay = Day ? SunWay.xyz : MoonWay.xyz, KeyLow = Day ? SunLow.rgb : MoonUp.w * float3(0.80, 0.90, 1.05), KeyIce = Day ? SunHigh.rgb : KeyLow;
float Angle = dot(Way, KeyWay);
float Forward = 0.0796 * (1.0 - 0.64) / pow(max(1.64 - 1.6 * Angle, 0.01), 1.5), Halo = 0.0796 * (1.0 - 0.25) / pow(max(1.25 - 1.0 * Angle, 0.01), 1.5), Back = 0.0796 * (1.0 - 0.09) / pow(max(1.09 + 0.6 * Angle, 0.01), 1.5);

// Ice, nine kilometres up: threads drawn out by the wind.
if (Up > 0.0 && SunHigh.w > 0.0)
{
	float2 P = Eye.xy + Way.xy * ToIce - Drift.zw;
	float2 Q = float2(0.94 * P.x + 0.34 * P.y, 0.94 * P.y - 0.34 * P.x);		// along the wind up there, and across
	Q.y += 2800.0 * (Noise.SampleLevel(NoiseSampler, Q / 95000.0, 3.0).r - 0.5) + 260.0 * (Noise.SampleLevel(NoiseSampler, Q / 31000.0 + 0.3, 2.0).g - 0.5);
	float Where = Noise.SampleLevel(NoiseSampler, Q / float2(170000.0, 110000.0) + 0.71, 2.0).g, Tufts = Noise.SampleLevel(NoiseSampler, Q / float2(52000.0, 23000.0), 1.0).r;
	float Threads = Noise.SampleLevel(NoiseSampler, float2(Q.y / 19000.0, Q.x / 88000.0), 0.0).b, Hairs = Noise.SampleLevel(NoiseSampler, float2(Q.y / 4300.0, Q.x / 52000.0) + 0.23, 0.0).b;
	float Ice = saturate((Where + 0.35 * Tufts - 1.35 + 1.25 * SunHigh.w) * 1.7) * (0.25 + 0.75 * Threads) * (0.45 + 0.55 * Hairs) * (0.3 + 0.7 * Tufts);
	float Thin = 1.0 - exp(-0.9 * Ice * Ice / max(Up, 0.12));
	float3 Lit = KeyIce * (0.6 * Forward + 0.4 * 0.0796) * 1.1 + Around * 0.9;
	Light = Light * (1.0 - Thin) + Lit * Thin * exp(-AirIce);
	Light += Air * (1.0 - Thin * (1.0 - BeforeIce));
}
else Light += Air;

// Low clouds. Long steps through clear air; at the first water one step back, and then short ones. Each looks how much water there is, and how much stands between it and the light.
if (Up > -0.02 && Cover.x > 0.0)
{
	const int Most = 72;
	float Left = 1.0, Far = min(ToTop, ToLow + 45000.0), Sum = 0.0, At = 0.0, Dice = C.Hash(Way.xy * 91000.0 + frac(Time) * 71.0);
	float Long = max((Far - ToLow) / 40.0, 25.0), Short = clamp(Long * 0.22, 14.0, 160.0), T = ToLow + Long * Dice;
	// The layer is not equally heavy everywhere, which shows from below; and there it is darkest near the horizon.
	float2 Under = Eye.xy + Way.xy * ToLow - Drift.xy;
	float Closed = smoothstep(0.75, 1.15, C.Gathered(Noise, NoiseSampler, Under, Cover.x));
	Under /= 7300.0;
	float Heavy = lerp(1.0, 0.45 + 0.75 * Noise.SampleLevel(NoiseSampler, Under, 1.0).r + 0.35 * Noise.SampleLevel(NoiseSampler, Under * 3.7 + 0.2, 1.0).g, 0.35 + 0.65 * Closed), Slant = lerp(1.0, 0.43 + 0.86 * saturate(Up), Closed);
	float3 Got = 0.0, Ground = KeyLow * (saturate(KeyWay.z) * 0.038 * SunLow.w) + Around * (0.12 * SunLow.w);		// what the ground sends back up
	int Dry = 9;
	for (int k = 0; k < Most && T < Far && Left > 0.02; ++k)
	{
		float3 P = float3(Eye.xy + Way.xy * T - Drift.xy, Eye.z + T * Up + T * T * Flat / (2.0 * Earth) - Cover.z);
		float Here = C.Gathered(Noise, NoiseSampler, P.xy, Cover.x), Core = P.z > 0.0 ? C.Inside(Billows, BillowsSampler, P, Cover.w, Here) : -1.0;
		float Wet = Core > 0.0 ? C.Water(Billows, BillowsSampler, P, Cover.w, Core, saturate(1.6 - T / 9000.0)) : 0.0;
		if (Wet > 0.0 && Dry > 8)
		{
			T -= Long - Short * Dice;
			Dry = 0;
			continue;
		}
		if (Wet > 0.0)
		{
			// Water on the way of the light: four looks, each further than the one before, and what may lie beyond the last.
			float Deep = 0.0, Reach = 40.0, Past = 0.0, Over = 0.0;
			float3 Q = P;
			for (int j = 0; j < 4; ++j)
			{
				Q = P + KeyWay * (Past + 0.5 * Reach);
				Over = Q.z > 0.0 ? C.Inside(Billows, BillowsSampler, Q, Cover.w, Here) : -1.0;
				if (Over > 0.0) Deep += Reach * (j < 2 ? C.Water(Billows, BillowsSampler, Q, Cover.w, Over, 0.0) : saturate(Over * 2.5));
				Past += Reach;
				Reach *= 2.4;
			}
			Deep = (Deep + saturate(Over * 2.5) * 0.8 * max(Cover.w - Q.z, 0.0) / max(KeyWay.z, 0.12)) * Cover.y * Heavy;
			// Light that has met one drop, two or three, and light that has met so many that it comes from everywhere.
			float Once = Forward * 0.75 + Back * 0.25, Often = 0.5 * Halo + 0.5 * 0.0796, High = P.z / Cover.w;
			float3 Lit = KeyLow * (Once * exp(-Deep) + 0.55 * Often * exp(-0.35 * Deep) + 0.19 * Slant / (1.0 + 0.075 * Deep));
			Lit += Around * (0.35 * lerp(1.0, SunLow.w, Closed) + saturate(1.6 * High) * (1.0 - 0.8 * Closed)) + (Ground + Lamps * (0.8 * C.Towns(P.xy + Drift.xy))) * (1.0 - 0.6 * High);
			float Pass = exp(-Cover.y * Wet * Short);
			Got += Lit * (Left * (1.0 - Pass));
			At += T * Left * (1.0 - Pass);
			Sum += Left * (1.0 - Pass);
			Left *= Pass;
			Dry = 0;
		}
		else ++Dry;
		T += Dry > 8 ? Long * (Core < -0.3 ? 1.8 : 1.0) : Short * (1.0 + 0.5 * Dry);
	}
	if (Sum > 0.0)
	{
		// Air in front of them. Under a closed sky no sun shines on it, and it is as grey as they are.
		float3 Veil = 1.0 - exp(-AirLow * (At / Sum / ToLow));
		Light = Light * Left + Got * (1.0 - SunLow.w * Veil) + Air * (saturate(Veil / Whole) * SunLow.w * (1.0 - Left));
	}
}
return Light;

// Hills: the aerial photograph gives the colour, close textures give what it cannot show. World-space normal.
float Wetness = Weather.x, Rain = Weather.z;
float3x2 P = float3x2(Position.xy, PositionX.xy, PositionY.xy);
float3 Seen = C.Look(Photo, PhotoSampler, float3x2(UV0, UV0X, UV0Y)).rgb * Exposure * float3(1.06, 0.98, 0.94);
// The survey's own contrast crushes scrub and woods, which send back 3 to 6 % of the light and not 1 %.
Seen *= 1.0 + 1.7 * exp(-C.Luminance(Seen) / 0.035);
float Light = C.Luminance(Seen);
float4 Wide = C.Look(Noise, NoiseSampler, P / 83.0);
float4 Middle = C.Look(Noise, NoiseSampler, C.Turned(P) / 9.0);

// Leaves are greener than they are blue or red; dry grass and scrub are in between.
float Leafy = saturate((Seen.g * 2.0 - Seen.r - Seen.b) / max(Light, 0.01) * 2.6 + 0.10);
float Steep = 1.0 - VertexNormal.z;
// Far woods are part of the relief (red of the points): their steep sides are leaves, not rock.
float Woods = saturate(Paint.r * 1.5);
float Rock = smoothstep(0.26, 0.46, Steep + 0.16 * (Middle.r - 0.5) + 0.10 * (Wide.r - 0.5) - 0.10 * Leafy) * (1.0 - Woods);

FCorniche::FLayer Grass = C.Layer(GrassColour, GrassColourSampler, GrassNormal, GrassNormalSampler, GrassArm, GrassArmSampler, P / 2.0);
FCorniche::FLayer Stones = C.Layer(StonesColour, StonesColourSampler, StonesNormal, StonesNormalSampler, StonesArm, StonesArmSampler, C.Turned(P) / 3.0);
Stones.Bump.xy = Stones.Bump.yx;
float3 GrassRelief = C.Relief(GrassColour, GrassColourSampler, Grass.Colour), StonesRelief = C.Relief(StonesColour, StonesColourSampler, Stones.Colour);
float Green = C.Through(saturate(Leafy * 1.15 - 0.10 + 0.5 * (Middle.g - 0.5)), Stones.Arm.r * 0.6 + 0.2, 4.0);
float3 Bump = lerp(Stones.Bump, Grass.Bump, Green);
float3 Detail = lerp(StonesRelief, GrassRelief, Green);
float3 Own = lerp(float3(0.245, 0.205, 0.150) * StonesRelief, float3(0.092, 0.098, 0.040) * GrassRelief, Green);
float2 Arm = lerp(Stones.Arm.rg, Grass.Arm.rg, Green);

// Cliffs, seen from the side they face.
float2 Away = abs(VertexNormal.xy);
float Side = smoothstep(-0.12, 0.12, Away.x - Away.y);
float3x2 East = float3x2(Position.y, -Position.z, PositionX.y, -PositionX.z, PositionY.y, -PositionY.z), South = float3x2(Position.x, -Position.z, PositionX.x, -PositionX.z, PositionY.x, -PositionY.z);
float3 CliffA = C.Look(CliffColour, CliffColourSampler, East / 20.0).rgb, CliffB = C.Look(CliffColour, CliffColourSampler, South / 20.0).rgb;
float3 BumpA = C.Unpacked(C.Look(CliffNormal, CliffNormalSampler, East / 20.0)), BumpB = C.Unpacked(C.Look(CliffNormal, CliffNormalSampler, South / 20.0));
float3 CliffRelief = C.Relief(CliffColour, CliffColourSampler, lerp(CliffB, CliffA, Side));
float3 CliffTone = float3(0.36, 0.335, 0.295) * (0.82 + 0.36 * Wide.g);

// Ground of towns and quays (green of the points): neither leaves nor rock.
float Paved = smoothstep(0.35, 0.65, Paint.g);
Rock *= 1.0 - Paved;

// Out of reach of the headlights the photograph is enough, and repeats nothing.
float Near = 1.0 - smoothstep(40.0, 260.0, Depth);
float3 Colour = Seen * lerp(1.0, Detail, 0.25 + 0.55 * Near);
Colour = lerp(Colour, Own * lerp(1.0, saturate(Light / 0.14 + 0.35), 0.6), 0.55 * Near);
Colour = lerp(Colour, lerp(Seen, CliffTone, 0.65) * lerp(1.0, CliffRelief, 0.9), Rock);
// Crowns from afar: the green of the leaves that stand near the road, lighter and darker as the photograph has them.
float3 Crowns = float3(0.046, 0.064, 0.022) * clamp(pow(max(Light, 1e-4) / 0.030, 0.6), 0.5, 2.2) * lerp(0.8, Seen / max(Light, 1e-4), 0.3);
Colour = lerp(Colour, Crowns * (0.62 + 0.42 * VertexNormal.z + 0.6 * (Middle.r - 0.5)), Woods);
float Smooth = 0.0;
[branch] if (Paved > 0.0)
{
	// Concrete where the photograph is light, asphalt where it is dark.
	float4 Fine = C.Look(Noise, NoiseSampler, P / 1.7), Grain = C.Look(Noise, NoiseSampler, C.Turned(P) / 0.31);
	float Pale = smoothstep(0.13, 0.22, Light);
	float2 Joint = 2.5 - abs(frac(Position.xy / 5.0) * 5.0 - 2.5), Across = max(abs(PositionX.xy) + abs(PositionY.xy), 0.012);
	float2 Line = saturate(1.0 - Joint / Across) * saturate(0.012 / Across);
	float3 Laid = lerp(Seen, clamp(Light, 0.055, 0.36) * float3(1.04, 1.0, 0.93), 0.65) * (0.80 + 0.24 * Fine.r + 0.18 * (Middle.r - 0.5) + lerp(0.5, 0.15, Pale) * Near * (Grain.g - 0.5));
	Colour = lerp(Colour, Laid * (1.0 - 0.6 * Pale * max(Line.x, Line.y)), Paved);
	Smooth = Paved;
}
float3 N = VertexNormal;
float3 Flat = float3(Bump.xy, 0.0) * (0.35 + 0.65 * Near) * (1.0 - 0.9 * Smooth);
float3 Wall = lerp(float3(BumpB.x, 0.0, -BumpB.y), float3(0.0, BumpA.x, -BumpA.y), Side) * 0.9;
N = normalize(N + lerp(Flat, Wall, Rock));

Roughness = lerp(lerp(0.86, 0.97, Arm.g), 0.86, Rock);
Roughness = lerp(Roughness, 0.78, Smooth);
Occlusion = lerp(lerp(1.0, Arm.r, 0.7 * Near), 1.0, max(Rock, Smooth)) * lerp(1.0, saturate(0.35 + 0.75 * VertexNormal.z), Woods);
Specular = lerp(0.30, 0.20, Green);
C.Soak(0.8 * Wetness, 0.0, 0.8, Colour, Roughness, Specular);
Normal = N;
return max(Colour, 0.004);

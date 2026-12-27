// Screens and the trim around them. What never changes comes from the picture of the model; the instruments are drawn here from the numbers of the simulation, sharp at any distance.
// Signals = speed (km/h), engine speed (rpm), gear (-1 reverse, 0 neutral), lamps on the panel (1 left, 2 right, 4 high beam, 8 a wheel slips). Signals2 = throttle, brake, boost (0 to 1).
float3 N = normalize(VertexNormal) * Facing;
float3 Art = C.Look(ColourMap, ColourMapSampler, float3x2(UV0, UV0X, UV0Y)).rgb;
bool Arc = Dials > 0.5;
float Bright = lerp(620.0, 38.0, Weather.w);
float2 Scale = Arc ? float2(0.365, 0.417) : float2(0.786, 0.771);
float2 P = (UV0 - (Arc ? float2(0.5015, 0.1990) : float2(0.1780, 0.9020))) * Scale;		// metres to the right and up: these pictures lie upside down
float Pixel = max(length(float2(UV0X.x, UV0Y.x)) * Scale.x, length(float2(UV0X.y, UV0Y.y)) * Scale.y);
bool Dash = Arc ? UV0.y < 0.392 : UV0.y > 0.840 && UV0.x < 0.345;
bool Shown = Arc ? UV0.y > 0.731 && UV0.y < 0.929 && UV0.x < 0.552 : (all(UV0 > float2(0.046, 0.688)) && all(UV0 < float2(0.337, 0.822))) || (UV0.x < 0.378 && UV0.y > 0.395 && UV0.y < 0.685);

float3 Light = 0.0;
float Speed = floor(abs(Signals.x) + 0.5);
float Gear = Signals.z < -0.5 ? 10.0 : Signals.z < 0.5 ? 11.0 : Signals.z;
float3 White = float3(0.92, 0.95, 1.0), Red = float3(1.0, 0.035, 0.02);
if (Dash && !Arc)
{
	// Two dials: engine speed on the left, road speed on the right.
	float Which = P.x < 0.0 ? -1.0 : 1.0;
	float Radius = 0.0405, Sweep = 4.36;
	float2 Q = P - float2(0.0810 * Which, 0.0);
	float2 S = C.Around(Q, Sweep);
	bool Left = Which < 0.0;
	float Value = saturate(Left ? Signals.y / 8000.0 : Speed / 320.0);
	float Parts = Left ? 8.0 : 8.0;
	float Inside = step(0.0, S.x) * step(S.x, 1.0);
	Light += White * 0.55 * C.Line(S.y - Radius, 0.00035, Pixel) * Inside;
	Light += White * 0.30 * C.Line(S.y - 0.52 * Radius, 0.00025, Pixel);
	Light += lerp(White, Red, Left ? step(6.75 / 8.0, S.x) : 0.0) * C.Marks(S, 0.985 * Radius, Sweep, Left ? 32.0 : 32.0, 4.0, 0.0052, Pixel);
	Light += Red * 0.9 * C.Line(S.y - 0.955 * Radius, 0.0011, Pixel) * (Left ? step(6.80 / 8.0, S.x) * step(S.x, 1.0) : 0.0);
	// The figure nearest to this place.
	float Near = clamp(round(S.x * Parts), 0.0, Parts);
	float Angle = (Near / Parts - 0.5) * Sweep;
	Light += White * C.Written(Signs, SignsSampler, Q - 0.735 * Radius * float2(sin(Angle), cos(Angle)), Left ? Near : Near * 40.0, Left ? 0.0056 : 0.0040, Pixel);
	// The needle and the light it drags along.
	float Behind = (Value - S.x) * Sweep;
	float Ring = smoothstep(0.52 * Radius, 0.56 * Radius, S.y) * smoothstep(0.995 * Radius, 0.97 * Radius, S.y);
	Light += float3(0.75, 0.06, 0.03) * 0.55 * Ring * Inside * step(0.0, Behind) * exp(-2.2 * Behind);
	Light += (Red + 0.25) * 1.3 * Ring * C.Line(Behind * S.y, 0.00080, Pixel);
	// In the middle of the dials: gear and speed.
	Light += White * (Left ? C.Sign(Signs, SignsSampler, Gear, 1.0, Q / 0.0195, Pixel / 0.0195) : C.Written(Signs, SignsSampler, Q - float2(0.0, 0.0018), Speed, 0.0100, Pixel));
	Light += White * 0.6 * C.Sign(Signs, SignsSampler, Left ? 20.0 : 16.0, 4.0, (Q + float2(0.0, 0.0145)) / 0.0062, Pixel / 0.0062);
	// Between them: boost, throttle and brake as bars, lamps above.
	float Row = clamp(round(-P.y / 0.0085), 0.0, 2.0);
	float2 Bar = float2(P.x + 0.0230, P.y + 0.0085 * Row);
	float Full = Row < 0.5 ? Signals2.z : Row < 1.5 ? Signals2.x : Signals2.y;
	float3 Tone = Row < 0.5 ? float3(0.25, 0.60, 1.0) : Row < 1.5 ? float3(0.30, 0.95, 0.45) : Red;
	if (abs(P.x) < 0.0232) Light += (Tone * step(Bar.x, 0.0460 * saturate(Full)) + 0.07 * White) * C.Line(Bar.y, 0.0014, Pixel) * step(0.08, frac(Bar.x / 0.0046 * 1.0));
	Light += White * 0.75 * C.Sign(Signs, SignsSampler, 28.0, 4.0, (P - float2(0.0, 0.0250)) / 0.0085, Pixel / 0.0085);
	Light += White * 0.35 * C.Line(P.y - 0.0185, 0.00015, Pixel) * step(abs(P.x), 0.024);
}
else if (Dash)
{
	// One wide arc for the engine, everything else below it.
	float Radius = 0.094, Sweep = 3.70;
	float2 Q = (P - float2(0.0, -0.034)) * float2(1.0, 1.12);
	float2 S = C.Around(Q, Sweep);
	float Value = saturate(Signals.y / 10000.0);
	float Inside = step(0.0, S.x) * step(S.x, 1.0);
	float3 Hot = lerp(lerp(float3(1.0, 0.80, 0.20), float3(1.0, 0.36, 0.02), saturate(S.x * 1.25)), Red, step(0.85, S.x));
	float Band = C.Line(S.y - 0.955 * Radius, 0.0034, Pixel) * Inside;
	float Late = step(0.845, Value) * step(0.5, frac(Time * 9.0));
	Light += Hot * Band * (step(S.x, Value) * (1.15 - 0.9 * Late) + 0.05 + 0.10 * step(0.85, S.x)) * step(0.10, frac(S.x * 50.0));
	Light += lerp(White, Red, step(0.845, S.x)) * C.Marks(S, 0.905 * Radius, Sweep, 50.0, 5.0, 0.0050, Pixel) * Inside;
	Light += Hot * 0.8 * C.Line(S.y - Radius, 0.00030, Pixel) * Inside;
	float Near = clamp(round(S.x * 10.0), 0.0, 10.0);
	float Angle = (Near / 10.0 - 0.5) * Sweep;
	Light += (Near > 8.5 ? Red : White) * C.Written(Signs, SignsSampler, (Q - 0.785 * Radius * float2(sin(Angle), cos(Angle))) / float2(1.0, 1.12), Near, 0.0085, Pixel);
	Light += Red * 1.7 * C.Line((Value - S.x) * Sweep * S.y, 0.00075, Pixel) * step(0.60 * Radius, S.y) * step(S.y, 0.99 * Radius);
	Light += White * C.Sign(Signs, SignsSampler, Gear, 1.0, (P - float2(0.0, 0.0020)) / 0.0520, Pixel / 0.0520);
	Light += White * C.Written(Signs, SignsSampler, P - float2(0.0, -0.0440), Speed, 0.0165, Pixel);
	Light += White * 0.6 * C.Sign(Signs, SignsSampler, 16.0, 4.0, (P - float2(0.0, -0.0630)) / 0.0095, Pixel / 0.0095);
	Light += Red * 0.9 * C.Sign(Signs, SignsSampler, 24.0, 4.0, (P + float2(0.0660, 0.0520)) / 0.0085, Pixel / 0.0085);
	// Throttle on the right, brake on the left, in steps.
	float2 Bar = float2(abs(P.x) - 0.1370 - 0.16 * P.y, P.y + 0.0450);
	float Full = P.x > 0.0 ? Signals2.x : Signals2.y;
	float High = Bar.y / 0.0620;
	Light += (P.x > 0.0 ? White : Red) * C.Line(Bar.x, 0.0042, Pixel) * step(0.0, High) * step(High, 1.0) * step(0.28, frac(High * 14.0)) * (step(High, Full) + 0.06);
}
if (Dash)
{
	// Lamps of the panel: indicators as arrows, high beam, wheels that slip.
	float2 Q = float2(abs(P.x) - (Arc ? 0.1200 : 0.0300), P.y - (Arc ? 0.0500 : 0.0250));
	float Arrow = min(0.0045 - Q.x, 0.62 * (Q.x + 0.0045) - abs(Q.y));
	float Lit = P.x < 0.0 ? fmod(Signals.w, 2.0) : fmod(floor(Signals.w / 2.0), 2.0);
	Light += float3(0.10, 1.0, 0.22) * saturate(Arrow / max(Pixel, 0.00001) + 0.5) * Lit * step(0.5, frac(Time * 1.5));
	float2 Dot = P - (Arc ? float2(-0.0300, -0.0600) : float2(-0.0120, -0.0330)), Other = P - (Arc ? float2(0.0300, -0.0600) : float2(0.0120, -0.0330));
	Light += float3(0.10, 0.35, 1.0) * saturate((0.0022 - length(Dot)) / max(Pixel, 0.00001) + 0.5) * fmod(floor(Signals.w / 4.0), 2.0);
	Light += float3(1.0, 0.55, 0.05) * saturate((0.0022 - length(Other)) / max(Pixel, 0.00001) + 0.5) * fmod(floor(Signals.w / 8.0), 2.0) * step(0.4, frac(Time * 6.0));
	Light = min(Light, 1.6) + float3(0.0018, 0.0022, 0.0030);
}
else if (Shown) Light = Art * 0.75;

bool Lit = Dash || Shown;
Emissive = Lit ? Light * Bright : 0.0;
Roughness = Lit ? 0.09 : lerp(0.45, 0.25, C.Luminance(Art));
Metallic = Lit ? 0.0 : 0.6 * smoothstep(0.10, 0.45, C.Luminance(Art));
Specular = Lit ? 0.4 : 0.5;
Occlusion = Paint.a;
Normal = N;
return Lit ? 0.004 : Art * 0.8;

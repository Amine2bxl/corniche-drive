// A lamp on the water: the column of glints between its foot and the eye, on the strip that Column.hlsl lays on the sea. Rest: where the lamp is. UV1: its kind (Street.hlsl), and a number of its own. Paint: in which of
// sixteen directions nothing stands between the lamp and the water, one bit each (red, green), and the room that the wind has there (blue).
FCorniche::FLamp L = C.LampOf(int(UV1.x + 0.5));
L.Place = Rest;
float On = smoothstep(0.30, 0.55, Weather.w + 0.1 * (UV1.y - 0.5));
float3 Way = Rest - Position, V = normalize(Eye - Position);
float Square = max(dot(Way, Way), 1.0);
Way /= sqrt(Square);
float Turn = frac(atan2(-Way.y, -Way.x) / 6.2832) * 16.0;
int Bits = int(Paint.r * 255.0 + 0.5) + 256 * int(Paint.g * 255.0 + 0.5), First = int(Turn) & 15;
float Clear = lerp(float((Bits >> First) & 1), float((Bits >> ((First + 1) & 15)) & 1), smoothstep(0.3, 0.7, frac(Turn)));
float2 Edge = abs(UV0 * 2.0 - 1.0);
Clear *= On * (1.0 - smoothstep(0.85, 1.0, Edge.x)) * (1.0 - smoothstep(0.6, 1.0, Edge.y));
if (Clear <= 0.0) return 0.0;

// The same waves as those of the sea below.
FCorniche::FWaves W = C.WavesAt(Waves, WavesSampler, Noise, NoiseSampler, float3x2(Position.xy, PositionX.xy, PositionY.xy), Time, Wind.xy, Paint.b, Weather.z);
float Fresnel = 0.02 + 0.98 * pow(1.0 - saturate(dot(V, normalize(Way + V))), 5.0);
float Candelas = L.Side + L.Candelas * C.LampCone(L, Way.z) * (1.0 - C.LampEnd(L, Square) * C.LampReal(L, Eye, Lamps.x));
return L.Colour * (Candelas * Clear * Fresnel * C.Glint(normalize(float3(-W.Slope, 1.0)), V, Way, W.Rough) / Square);

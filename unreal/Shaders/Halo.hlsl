// A lamp seen from afar: a point that sends the same light however small it becomes. UV1: kind of the lamp (Street.hlsl), and a number of its own.
float2 P = UV0 * 2.0 - 1.0;
float Dot = saturate(1.0 - dot(P, P)), Away = length(Eye - Position), Wide = max(0.22, 1.6 * Signals.x * Away);
FCorniche::FLamp L = C.LampOf(int(UV1.x + 0.5));
float On = smoothstep(0.30, 0.55, Weather.w + 0.1 * (UV1.y - 0.5));
// Close by, the lamp itself can be seen.
return L.Colour * ((L.Side + (L.Outer < -1.0 ? L.Candelas : 0.0)) * On * smoothstep(80.0, 260.0, Away) * 3.0 * Dot * Dot / (3.14159 * Wide * Wide));

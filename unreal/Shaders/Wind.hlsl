// Plants in the wind. UV1 = (its turn, 0 to 1; how far this point goes in a breeze of 10 m/s, in metres): the same on a branch and on its leaves, so that they stay together. World position offset, centimetres.
float Speed = length(Wind.xy);
float2 Way = Wind.xy / max(Speed, 0.01), Across = float2(-Way.y, Way.x);
float Reach = UV1.y * min(Speed * 0.1, 2.2), Turn = 6.2832 * UV1.x;
// Gusts cross the country in long waves; each plant answers at a pace of its own.
float Along = dot(Position.xy, float2(0.8, 0.6));
float Gust = 0.55 + 0.27 * sin(0.047 * Along - 0.61 * Time) + 0.18 * sin(0.013 * Along - 0.23 * Time + 1.7);
float Pace = 1.7 + 0.9 * Tint.a;
float Swing = sin(Pace * Time + 0.35 * Along + Turn), Flutter = sin(5.3 * Time + 2.0 * Turn + 1.9 * Position.x) * sin(3.1 * Time + 1.3 * Position.y);
float2 Lean = Way * (0.9 * Gust + 0.35 * Swing * Gust + 0.12 * Flutter) + Across * (0.30 * sin(0.8 * Pace * Time + Turn) * Gust + 0.12 * Flutter);
return float3(Lean, -0.25 * Gust + 0.18 * Flutter) * Reach * 100.0;

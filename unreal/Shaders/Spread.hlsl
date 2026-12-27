// Turns the small square of each lamp towards the eye and keeps it three pixels wide (Halo.hlsl). Signals.x: angle of one pixel. World position offset, centimetres.
float3 Way = Eye - Position;
float Away = max(length(Way), 0.01);
Way /= Away;
float3 Right = normalize(float3(-Way.y, Way.x, 0.0) + float3(1e-5, 0.0, 0.0));
float2 Corner = (UV0 * 2.0 - 1.0) * max(0.22, 1.6 * Signals.x * Away);
// In front of the lamp, which would hide it.
return (Right * Corner.x + cross(Way, Right) * Corner.y + Way * min(0.4, 0.5 * Away)) * 100.0;

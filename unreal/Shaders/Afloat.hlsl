// Boats rise a little and rock about the water line, each at its own pace. UV0 = (how far a point one metre up goes to the side, how far the boat rises), in metres. World position offset, centimetres.
float Own = 6.2832 * Tint.a, Swell = 0.6 + 0.05 * min(length(Wind.xy), 12.0);
float Roll = 0.65 * sin((1.25 + 0.35 * Tint.a) * Time + 3.0 * Own) + 0.35 * sin(0.71 * Time + Own);
return float3(float2(cos(5.0 * Own), sin(5.0 * Own)) * Roll * UV0.x * Position.z, UV0.y * sin(0.83 * Time + 2.0 * Own)) * Swell * 100.0;

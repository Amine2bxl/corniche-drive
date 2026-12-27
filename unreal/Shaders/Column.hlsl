// Lays the strip of Glitter.hlsl on the sea: from the foot of the lamp towards the eye, as long and as wide as the steepest waves send its light to the eye. World position offset, centimetres.
float High = max(Position.z, 0.5), Eyes = max(Eye.z, 0.5);
float2 Way = Eye.xy - Position.xy;
float Far = max(length(Way), 1.0);
Way /= Far;
float Steep = 3.0 * sqrt(0.5 * (0.003 + 0.00512 * min(length(Wind.xy), 20.0)));
// Where still water would mirror the lamp, and how far around it waves do.
float Middle = Far * High / (High + Eyes);
float Start = min(High / (2.0 * Steep + Eyes / Far), 0.6 * Middle), End = max(Far - Eyes / (2.0 * Steep + High / Far), Middle + 2.0 * Steep * High);
float Along = lerp(Start, End, UV0.x);
float Across = (UV0.y * 2.0 - 1.0) * Steep * lerp(High, Eyes, saturate(Along / Far));
return float3(Way * Along + float2(-Way.y, Way.x) * Across, 0.12 - Position.z) * 100.0;

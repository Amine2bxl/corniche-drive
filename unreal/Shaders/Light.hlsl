// What shines: street lamps from dusk to dawn, tunnels all day (UV1.y = 1). The colour is a share of 20 000 candelas per square metre.
float On = max(step(0.5, UV1.y), smoothstep(0.30, 0.55, Weather.w + 0.1 * (Tint.a - 0.5)));
Emissive = C.FromBytes(Paint.rgb) * 20000.0 * On;
Roughness = 0.25;
return float3(0.55, 0.55, 0.53);

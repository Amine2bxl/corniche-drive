// Leaves, needles and blades of grass, drawn as they are: no picture of leaves, no holes. World-space normal, bent towards the outside of the crown.
float Wetness = Weather.x;
float Middle = abs(UV0.x * 2.0 - 1.0);
// The points are painted lighter than leaves are, because bytes are coarse in the dark: leaves send back 5 to 12 % of the light.
float3 Green = C.FromBytes(Paint.rgb) * Tint.rgb * 0.60;
Green *= lerp(1.18, 0.96, smoothstep(0.0, 0.4, Middle));
// No two plants are quite alike: some are yellower, some darker.
Green *= lerp(float3(1.12, 1.03, 0.85), float3(0.90, 0.97, 1.08), Tint.a);
Occlusion = Paint.a;
// Deep inside the crown the light has already been through other leaves.
Through = Green * float3(1.05, 1.20, 0.45) * lerp(0.35, 1.0, Paint.a);
Roughness = lerp(0.62, 0.48, Middle);
Specular = 0.35;
C.Soak(0.7 * Wetness, 0.0, 0.25, Green, Roughness, Specular);
Normal = VertexNormal;
return max(Green, 0.004);

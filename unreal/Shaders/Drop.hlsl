// A falling drop as the shutter sees it: a pale streak that takes the light of what is around it.
float2 P = UV0 * 2.0 - 1.0;
float Shape = (1.0 - P.y * P.y) * smoothstep(0.0, 0.25, UV0.x) * smoothstep(1.0, 0.75, UV0.x);
// As pale as it has been drawn too wide, and never right in front of the eye, where it would be a bar across the picture.
float Thin = 0.0012 / max(0.0012, 0.0009 * Depth);
Opacity = 0.42 * Shape * Thin * smoothstep(0.35, 1.3, Depth) * (1.0 - smoothstep(5.8, 7.4, Depth)) * lerp(0.6, 1.0, UV1.y);
return float3(0.86, 0.89, 0.92);

// Parts with a picture of their own: the cockpit of the SVJ, its engine. Dark parts of the picture take the leather of the car, red ones its accent, rows of stitches its thread.
float3 N = normalize(VertexNormal) * Facing;
float3 Inner = C.Within(N, AxisX, AxisY, AxisZ);
float3 StepX = C.Within(PositionX, AxisX, AxisY, AxisZ), StepY = C.Within(PositionY, AxisX, AxisY, AxisZ);
float3 Arm;
float3 Bumped = C.Grained(NormalMap, NormalMapSampler, ArmMap, ArmMapSampler, Inner, Local, StepX, StepY, Metres, Depth, Arm);
float3 Art = C.Look(ColourMap, ColourMapSampler, float3x2(UV0, UV0X, UV0Y)).rgb;
float Light = dot(Art, 0.3333);
float Bright = smoothstep(0.16, 0.30, Light);
float Red = smoothstep(0.12, 0.30, Art.r - max(Art.g, Art.b));
float3 Colour = lerp(Tone.rgb * clamp(Light / 0.021, 0.35, 1.6), Art, Bright);
Colour = lerp(Colour, Accent.rgb, Red);
float Rows = Stitched * step(frac(UV0.y), 0.084) * step(Local.z, 0.92);		// under the roof these rows are too coarse
float Thread = smoothstep(0.10, 0.42, Light) * Rows;
Colour = lerp(Colour, lerp(Tone.rgb, Seam.rgb * (0.55 + 0.45 * smoothstep(0.42, 0.85, Light)), Thread), Rows);
float Hard = max(Bright, Red) * (1.0 - Rows);
Bumped = normalize(lerp(Bumped, Inner, Hard));
Roughness = lerp(saturate(UV1.x + 0.4 * (Arm.g - 0.55)), 0.38, Hard);
Metallic = Steel * Bright * (1.0 - Red);
Specular = 0.40;
Occlusion = Paint.a * lerp(1.0, Arm.r, 0.5 * (1.0 - Hard));
Normal = C.Without(Bumped, AxisX, AxisY, AxisZ);
return Colour;

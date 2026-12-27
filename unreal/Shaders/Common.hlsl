// Helpers of all materials. Content/Python/corniche/materials.py pastes this file inside a struct, in the code of a Custom node: no globals, no includes.
// Directions as in Unreal (x east, y south, z up); lengths in metres.

float Hash(float2 P)
{
	float3 Q = frac(P.xyx * 0.1031);
	Q += dot(Q, Q.yzx + 33.33);
	return frac((Q.x + Q.y) * Q.z);
}

float3 Hash3(float2 P)
{
	float3 Q = frac(P.xyx * float3(0.1031, 0.1030, 0.0973));
	Q += dot(Q, Q.yxz + 33.33);
	return frac((Q.xxy + Q.yzz) * Q.zyx);
}

float Luminance(float3 Colour) { return dot(Colour, float3(0.2126, 0.7152, 0.0722)); }

/** Vertex colours are kept as the bytes of an image. */
float3 FromBytes(float3 Colour) { return pow(max(Colour, 0.0), 2.2); }

/** 1 on a stripe, 0 beside it. */
float Stripe(float Distance, float HalfWidth, float Soft) { return 1.0 - smoothstep(HalfWidth - Soft, HalfWidth + Soft, abs(Distance)); }

/** A bump of height 1. */
float Bell(float Distance, float Width) { return exp(-Distance * Distance / (Width * Width)); }

float3 Unpacked(float4 Texel)
{
	float3 N;
	N.xy = Texel.xy * 2.0 - 1.0;
	N.z = sqrt(saturate(1.0 - dot(N.xy, N.xy)));
	return N;
}

/**
 * Places on a texture are 3 x 2: the place itself, then how far it moves to the next pixel to the right and to the one below. Divide by the metres that the picture spans and all three rows follow.
 * Nanite shades in compute shaders, where a Custom node has no derivatives of its own: without these the texture would be read at its full size at any distance.
 */
float4 Look(Texture2D Map, SamplerState Taps, float3x2 At) { return Map.SampleGrad(Taps, At[0], At[1], At[2]); }

float3x2 Turned(float3x2 At) { return float3x2(At[0].yx, At[1].yx, At[2].yx); }
float3x2 Mirrored(float3x2 At) { return float3x2(-At[0].x, At[0].y, -At[1].x, At[1].y, -At[2].x, At[2].y); }
float3x2 Moved(float3x2 At, float2 By) { return float3x2(At[0] + By, At[1], At[2]); }
float3x2 Over(float3x2 At, float2 Metres) { return float3x2(At[0] / Metres, At[1] / Metres, At[2] / Metres); }

/** Places for the noise on any surface: from above, and sliding with the height on walls. */
float3x2 Leaning(float3 Position, float3 PositionX, float3 PositionY)
{
	float2 Lean = float2(0.71, 0.53);
	return float3x2(Position.xy + Position.z * Lean, PositionX.xy + PositionX.z * Lean, PositionY.xy + PositionY.z * Lean);
}

/** Detail of a texture without its colour: 1 on average. The smallest mip holds the mean. */
float3 Relief(Texture2D Map, SamplerState Taps, float3 Texel) { return Texel / max(Map.SampleLevel(Taps, float2(0.5, 0.5), 12.0).rgb, 0.02); }

/** One sample of a surface. */
struct FLayer
{
	float3 Colour;
	float3 Bump;	// tangent space
	float3 Arm;	// occlusion, roughness, metal
};

FLayer Layer(Texture2D ColourMap, SamplerState ColourTaps, Texture2D NormalMap, SamplerState NormalTaps, Texture2D ArmMap, SamplerState ArmTaps, float3x2 At)
{
	FLayer L;
	L.Colour = Look(ColourMap, ColourTaps, At).rgb;
	L.Bump = Unpacked(Look(NormalMap, NormalTaps, At));
	L.Arm = Look(ArmMap, ArmTaps, At).rgb;
	return L;
}

FLayer Mixed(FLayer A, FLayer B, float Share)
{
	FLayer L;
	L.Colour = lerp(A.Colour, B.Colour, Share);
	L.Bump = lerp(A.Bump, B.Bump, Share);
	L.Arm = lerp(A.Arm, B.Arm, Share);
	return L;
}

/** Turns a share into one that follows a relief from 0 to 1: the second surface fills the hollows of the first one before it covers its tops. */
float Through(float Share, float Height, float Sharpness) { return saturate((1.3 * Share - 0.15 - saturate(Height)) * Sharpness + 0.5); }

/** Rings that drops leave on water: slope of the surface. */
float2 Rings(float2 P, float Time, float Rain)
{
	float2 Slope = 0.0;
	for (int Layer = 0; Layer < 2; ++Layer)
	{
		float2 Q = P * (Layer == 0 ? 5.0 : 8.3) + Layer * 17.3;
		float2 Cell = floor(Q);
		float3 Chance = Hash3(Cell + floor(Time * 1.4 + Hash(Cell)) * 7.0);
		float Age = frac(Time * 1.4 + Hash(Cell));
		float2 From = Q - Cell - 0.25 - 0.5 * Chance.xy;
		float Far = length(From);
		float Wave = (Far - 0.55 * Age) * 14.0;
		Slope += step(Chance.z, 0.25 + Rain) * (From / max(Far, 0.001)) * sin(Wave * 3.1416) * exp(-Wave * Wave) * (1.0 - Age);
	}
	return Slope * saturate(Rain * 3.0) * 0.5;
}

/** What water does to a rough surface: the pores fill, light is caught in them, then a film hides them. `Film` 0 to 1, `Pool` 0 to 1. */
void Soak(float Film, float Pool, float Porous, inout float3 Colour, inout float Roughness, inout float Specular)
{
	float Damp = saturate(Film * 1.6);
	Colour *= lerp(1.0, lerp(0.75, 0.45, Porous), max(Damp, Pool));
	Roughness = lerp(Roughness, 0.22 + 0.25 * Roughness, Damp);
	Roughness = lerp(Roughness, 0.045, Pool);
	Specular = lerp(Specular, 0.25, max(Damp * 0.6, Pool));
}

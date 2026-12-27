// What the wind makes of the sea. Pasted in front of the materials that name it: the water itself, and the lights that it mirrors.

struct FWaves
{
	float2 Slope;	// of the waves that a pixel can show
	float Rough;	// variance of the slopes of all the others
	float Crest, Lace;	// where foam comes from
	float Patch;	// slow stains that slide over the water
};

/** From the height of these roads the waves are slopes, not relief, and what a pixel cannot show of them becomes roughness: the variance of the slopes grows with the wind (Cox and Munk, 1954). Room: that the wind has, 0 to 1. */
FWaves WavesAt(Texture2D Waves, SamplerState WavesTaps, Texture2D Noise, SamplerState NoiseTaps, float3x2 P, float Time, float2 Wind, float Room, float Rain)
{
	float Speed = min(length(Wind), 20.0);
	// Gusts ruffle the water in patches and leave slicks between them.
	float4 Wide = Look(Noise, NoiseTaps, P / 1370.0), Middle = Look(Noise, NoiseTaps, Turned(P) / 410.0);
	float Gust = 0.35 + 0.70 * Wide.r + 0.60 * Middle.g;
	float Variance = 0.003 + 0.00512 * Speed;
	// Long waves need room and wind, ripples come at once.
	float3 Shares = Variance * float3(0.28 * Room * Room * saturate(0.25 + 0.15 * Speed), 0.29 * lerp(0.3, 1.0, Room) * Gust, 0.28 * lerp(0.6, 1.0, Room) * Gust);
	FWaves W;
	W.Slope = 0.0;
	W.Rough = 0.0004 + 0.15 * Variance * Gust + 0.010 * Rain;
	W.Crest = 0.0;
	W.Lace = 0.0;
	W.Patch = Middle.a;
	for (int Size = 0; Size < 3; ++Size)
	{
		float Tile = Size == 0 ? 139.0 : Size == 1 ? 23.3 : 3.9;
		float Pace = sqrt(9.81 * Tile / (8.0 * 6.2832));	// waves of which eight fill a tile
		for (int Way = 0; Way < 2; ++Way)
		{
			// The breeze of the afternoon sends them to the north-east. The heading is fixed: tiles that turned with the wind would sweep over the bay.
			float Turn = -1.05 + (Way == 0 ? -0.35 : 0.42) + 0.21 * Size;
			float2 X = float2(cos(Turn), sin(Turn)), Y = float2(-X.y, X.x);
			float3x2 At = float3x2(dot(P[0], X) - Pace * Time, dot(P[0], Y), dot(P[1], X), dot(P[1], Y), dot(P[2], X), dot(P[2], Y));
			float4 Texel = Look(Waves, WavesTaps, Moved(At / Tile, float2(0.37, 0.61) * (Way + 2 * Size)));
			float2 S = (Texel.rg * 2.0 - 1.0) * 4.0;
			W.Slope += (S.x * X + S.y * Y) * sqrt(0.5 * Shares[Size]);
			W.Rough += max(8.0 * Texel.b - dot(S, S), 0.0) * 0.5 * Shares[Size];
			W.Crest += Size == 0 ? 0.5 * Texel.a : 0.0;
			W.Lace += Size == 1 ? 0.5 * Texel.a : 0.0;
		}
	}
	return W;
}

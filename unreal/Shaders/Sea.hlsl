// The sea. From the height of these roads its waves are slopes, not relief, and what a pixel cannot show of them becomes roughness: the variance of the slopes grows with the wind (Cox and Munk, 1954). World-space normal.
float Speed = min(length(Wind.xy), 20.0), Room = Paint.r;
float3x2 P = float3x2(Position.xy, PositionX.xy, PositionY.xy);
// Gusts ruffle the water in patches and leave slicks between them.
float4 Wide = C.Look(Noise, NoiseSampler, P / 1370.0), Middle = C.Look(Noise, NoiseSampler, C.Turned(P) / 410.0);
float Gust = 0.35 + 0.70 * Wide.r + 0.60 * Middle.g;
float Variance = 0.003 + 0.00512 * Speed;
// Long waves need room and wind, ripples come at once.
float3 Shares = Variance * float3(0.28 * Room * Room * saturate(0.25 + 0.15 * Speed), 0.29 * lerp(0.3, 1.0, Room) * Gust, 0.28 * lerp(0.6, 1.0, Room) * Gust);
float Rough = 0.0004 + 0.15 * Variance * Gust + 0.010 * Weather.z;

float2 Slope = 0.0;
float Crest = 0.0, Lace = 0.0;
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
		float4 Texel = C.Look(Waves, WavesSampler, C.Moved(At / Tile, float2(0.37, 0.61) * (Way + 2 * Size)));
		float2 S = (Texel.rg * 2.0 - 1.0) * 4.0;
		Slope += (S.x * X + S.y * Y) * sqrt(0.5 * Shares[Size]);
		Rough += max(8.0 * Texel.b - dot(S, S), 0.0) * 0.5 * Shares[Size];
		Crest += Size == 0 ? 0.5 * Texel.a : 0.0;
		Lace += Size == 1 ? 0.5 * Texel.a : 0.0;
	}
}

// A wave that would mirror what lies under the water shows the next wave instead, which mirrors the sky.
float3 N = normalize(VertexNormal - float3(Slope, 0.0));
float3 Mirror = 2.0 * dot(ToEye, N) * N - ToEye;
Mirror -= 2.0 * min(dot(Mirror, VertexNormal), 0.0) * VertexNormal;
N = normalize(ToEye + Mirror);

// What comes back out of the water: sand and weed near the shore, blue without end further out. The map is 8704 m by 5120 m, the picture of the coast 32768 m wide.
float2 OnMap = Position.xy / float2(8704.0, 5120.0);
float Inside = 1.0 - smoothstep(0.485, 0.499, max(abs(OnMap.x), abs(OnMap.y)));
float4 Shallow = C.Look(Shore, ShoreSampler, float3x2(clamp(OnMap, -0.499, 0.499) + 0.5, PositionX.xy / float2(8704.0, 5120.0), PositionY.xy / float2(8704.0, 5120.0)));
float2 OnCoast = Position.xy / 32768.0;
float Close = 1.0 - smoothstep(0.42, 0.49, max(abs(OnCoast.x), abs(OnCoast.y)));
float3 Beyond = lerp(Deep, C.Look(Coast, CoastSampler, float3x2(clamp(OnCoast, -0.499, 0.499) + 0.5, PositionX.xy / 32768.0, PositionY.xy / 32768.0)).rgb, Close);
float3 Colour = lerp(Beyond, Shallow.rgb, Inside);
Colour *= 1.0 - pow(1.0 - saturate(dot(N, ToEye)), 5.0);

// Foam: on crests that break in a fresh wind (Monahan and O'Muircheartaigh, 1980), and where the swell washes the rocks.
float Caps = 3.84e-6 * pow(max(Speed, 0.01), 3.41) * Room, Edge = 1.0 - sqrt(0.5 * Caps);
float Foam = smoothstep(Edge - 0.012, Edge + 0.012, Crest) * saturate(0.35 + Lace);
float Away = lerp(32.0, 32.0 * Shallow.a, Inside);
float Wash = (0.8 + 4.5 * Middle.a * Middle.a) * (0.75 + 0.25 * sin(0.7 * Time + 40.0 * Middle.r)) * saturate(0.25 + 0.12 * Speed) * Room;
Foam = max(Foam, (1.0 - smoothstep(0.3 * Wash, Wash, Away)) * saturate(1.7 * Lace - 0.25));
Colour = lerp(Colour, 0.70, Foam);

Roughness = lerp(pow(Rough, 0.25), 0.85, Foam);
Specular = 0.25;
Normal = N;
return Colour;

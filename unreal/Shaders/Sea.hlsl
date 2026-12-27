// The sea. Its waves are slopes, not relief (Waves.hlsl). World-space normal.
float Speed = min(length(Wind.xy), 20.0), Room = Paint.r;
float3x2 P = float3x2(Position.xy, PositionX.xy, PositionY.xy);
FCorniche::FWaves W = C.WavesAt(Waves, WavesSampler, Noise, NoiseSampler, P, Time, Wind.xy, Room, Weather.z);

// A wave that would mirror what lies under the water shows the next wave instead, which mirrors the sky.
float3 N = normalize(VertexNormal - float3(W.Slope, 0.0));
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
float Foam = smoothstep(Edge - 0.012, Edge + 0.012, W.Crest) * saturate(0.35 + W.Lace);
float Away = lerp(32.0, 32.0 * Shallow.a, Inside);
float Wash = (0.8 + 4.5 * W.Patch * W.Patch) * (0.75 + 0.25 * sin(0.7 * Time + 40.0 * W.Patch)) * saturate(0.25 + 0.12 * Speed) * Room;
Foam = max(Foam, (1.0 - smoothstep(0.3 * Wash, Wash, Away)) * saturate(1.7 * W.Lace - 0.25));
Colour = lerp(Colour, 0.70, Foam);

Roughness = lerp(pow(W.Rough, 0.25), 0.85, Foam);
Specular = 0.25;
Normal = N;
return Colour;

// Path tracer for check pictures. __main__.py puts the materials in front of this file: struct In, struct Out and Shade().

struct Point { float px, py, pz, nx, ny, nz, u0, v0, u1, v1; uint colour; };
struct Record { uint firstIndex, firstPoint, firstFace, photo; float red, green, blue, chance; };
struct Lamp { float3 place; float power; float3 colour; float spread; };

RaytracingAccelerationStructure world;
StructuredBuffer<Point, ScalarDataLayout> points;
StructuredBuffer<uint> indices;
StructuredBuffer<uint> faces;
StructuredBuffer<Record, ScalarDataLayout> records;
StructuredBuffer<Lamp, ScalarDataLayout> lamps;
Texture2D<float4> skyMap;
SamplerState skyTaps;
RWTexture2D<float4> light, albedo, facing;

struct View { float3 eye, right, up, ahead, sun, sunLight; float2 size; float tangent, sunSize, skyGain; uint frame, bounces, lampCount; float4 weather; float time; float seaLevel; };
ConstantBuffer<View> view;

struct Chance
{
	uint state;
	[mutating] float next() { state = state * 747796405u + 2891336453u; uint w = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u; return float((w >> 22u) ^ w) * 2.3283064e-10; }
	[mutating] float2 pair() { return float2(next(), next()); }
};

float3 sky(float3 d)
{
	const float high = asin(clamp(d.y, -1.0, 1.0)) / 1.5707963;
	const float v = 0.5 - 0.5 * sign(high) * sqrt(abs(high));
	return skyMap.SampleLevel(skyTaps, float2(frac(atan2(d.z, d.x) / 6.2831853), v), 0).rgb * view.skyGain;
}

void around(float3 n, out float3 a, out float3 b)
{
	const float s = n.z >= 0.0 ? 1.0 : -1.0, k = -1.0 / (s + n.z), m = n.x * n.y * k;
	a = float3(1.0 + s * n.x * n.x * k, s * m, -s * n.x);
	b = float3(m, s + n.y * n.y * k, -n.y);
}

float3 onCosine(float3 n, float2 u)
{
	float3 a, b;
	around(n, a, b);
	const float r = sqrt(u.x), t = 6.2831853 * u.y;
	return normalize(a * (r * cos(t)) + b * (r * sin(t)) + n * sqrt(max(1.0 - u.x, 0.0)));
}

/** Half vector of the visible facets (Heitz 2018). */
float3 onFacets(float3 v, float3 n, float alpha, float2 u)
{
	float3 a, b;
	around(n, a, b);
	const float3 local = float3(dot(v, a), dot(v, b), max(dot(v, n), 1e-4));
	const float3 h = normalize(float3(alpha * local.xy, local.z));
	const float l = dot(h.xy, h.xy);
	const float3 t1 = l > 0.0 ? float3(-h.y, h.x, 0.0) / sqrt(l) : float3(1.0, 0.0, 0.0), t2 = cross(h, t1);
	const float r = sqrt(u.x), p = 6.2831853 * u.y, x = r * cos(p), s = 0.5 * (1.0 + h.z);
	const float y = (1.0 - s) * sqrt(1.0 - x * x) + s * r * sin(p);
	const float3 q = x * t1 + y * t2 + sqrt(max(0.0, 1.0 - x * x - y * y)) * h;
	const float3 m = normalize(float3(alpha * q.xy, max(0.0, q.z)));
	return normalize(a * m.x + b * m.y + n * m.z);
}

float shadowed(float cosine, float alpha) { return 2.0 * cosine / (cosine + sqrt(alpha * alpha + (1.0 - alpha * alpha) * cosine * cosine)); }

float3 respond(float3 v, float3 l, float3 n, float3 base, float3 f0, float alpha, float metal)
{
	const float nl = saturate(dot(n, l)), nv = max(abs(dot(n, v)), 1e-3);
	if (nl <= 0.0) return 0.0;
	const float3 h = normalize(v + l);
	const float nh = saturate(dot(n, h)), vh = saturate(dot(v, h)), d = nh * nh * (alpha * alpha - 1.0) + 1.0;
	const float3 f = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
	return nl * (base * (1.0 - metal) * (1.0 - f) / 3.1415927 + f * (alpha * alpha / (3.1415927 * d * d)) * shadowed(nl, alpha) * shadowed(nv, alpha) / (4.0 * nl * nv));
}

bool open(float3 from, float3 toward, float far)
{
	RayQuery<RAY_FLAG_ACCEPT_FIRST_HIT_AND_END_SEARCH | RAY_FLAG_FORCE_OPAQUE> query;
	RayDesc ray = { from, 0.0, toward, far };
	query.TraceRayInline(world, RAY_FLAG_NONE, 0xff, ray);
	query.Proceed();
	return query.CommittedStatus() == COMMITTED_NOTHING;
}

float3 unpackPoint(Point p) { return float3(p.px, p.py, p.pz); }

[shader("compute")]
[numthreads(8, 8, 1)]
void Trace(uint3 id : SV_DispatchThreadID)
{
	if (any(float2(id.xy) >= view.size)) return;
	Chance dice = { (id.x * 1973u + id.y * 9277u + view.frame * 26699u) | 1u };
	dice.next();
	const float2 at = (float2(id.xy) + dice.pair()) / view.size * 2.0 - 1.0;
	float3 from = view.eye, toward = normalize(view.ahead + view.right * (at.x * view.tangent) - view.up * (at.y * view.tangent * view.size.y / view.size.x));
	float3 total = 0.0, share = 1.0;
	bool mirrored = true;
	float wander = 0.0;
	for (uint bounce = 0; bounce <= view.bounces; ++bounce)
	{
		RayQuery<RAY_FLAG_FORCE_OPAQUE> query;
		RayDesc ray = { from, 0.0, toward, 60000.0 };
		query.TraceRayInline(world, RAY_FLAG_NONE, 0xff, ray);
		query.Proceed();
		const bool hit = query.CommittedStatus() == COMMITTED_TRIANGLE_HIT;
		const float far = hit ? query.CommittedRayT() : 60000.0;
		// The sea, a plane, unless something stands in front of it.
		const float sea = toward.y < -1e-5 ? (view.seaLevel - from.y) / toward.y : -1.0;
		const bool onSea = sea > 0.0 && sea < far;
		if (!hit && !onSea)
		{
			total += share * sky(toward);
			if (bounce == 0) { albedo[id.xy] += float4(1, 1, 1, 0); facing[id.xy] += float4(0, 0, 0, 0); }
			break;
		}

		In input;
		Out o;
		o.Base = 0.5; o.Normal = float3(0, 0, 1); o.Roughness = 0.5; o.Metallic = 0.0; o.Specular = 0.5; o.Occlusion = 1.0; o.Emissive = 0.0; o.world = false;
		float3 where, plain, n;
		if (onSea)
		{
			where = from + toward * sea;
			plain = float3(0, 1, 0);
			const float2 w = where.xz;
			const float calm = 1.0 / (1.0 + 0.0008 * sea);
			n = normalize(float3(0.030 * sin(w.x * 1.1 + 2.0 * sin(w.y * 0.31)) + 0.025 * sin(w.x * 3.7 + w.y * 2.9) + 0.02 * sin(w.y * 9.1 - w.x * 5.3), 1.0, 0.030 * sin(w.y * 1.4 + 1.7 * sin(w.x * 0.23)) + 0.025 * sin(w.y * 4.1 - w.x * 2.2) + 0.02 * sin(w.x * 8.3 + w.y * 6.1)) * float3(calm, 1.0, calm));
			o.Base = float3(0.008, 0.030, 0.040); o.Roughness = 0.12 + 0.10 * (1.0 - calm); o.Specular = 0.25;
		}
		else
		{
			const Record r = records[query.CommittedInstanceID()];
			const uint face = query.CommittedPrimitiveIndex(), first = r.firstIndex + 3 * face;
			const Point a = points[r.firstPoint + indices[first]], b = points[r.firstPoint + indices[first + 1]], c = points[r.firstPoint + indices[first + 2]];
			const float2 bc = query.CommittedTriangleBarycentrics();
			const float3 weight = float3(1.0 - bc.x - bc.y, bc);
			const float3x4 out34 = query.CommittedObjectToWorld3x4();
			const float3 pa = unpackPoint(a), pb = unpackPoint(b), pc = unpackPoint(c);
			where = from + toward * far;
			plain = normalize(mul((float3x3)out34, cross(pb - pa, pc - pa)));
			const float3 na = float3(a.nx, a.ny, a.nz), nb = float3(b.nx, b.ny, b.nz), nc = float3(c.nx, c.ny, c.nz);
			n = normalize(mul((float3x3)out34, na * weight.x + nb * weight.y + nc * weight.z));
			if (dot(plain, toward) > 0.0) { plain = -plain; n = -n; }
			if (dot(n, plain) < 0.05) n = plain;
			const float2 ua = float2(a.u0, a.v0), ub = float2(b.u0, b.v0), uc = float2(c.u0, c.v0);
			input.UV0 = ua * weight.x + ub * weight.y + uc * weight.z;
			input.UV1 = float2(a.u1, a.v1) * weight.x + float2(b.u1, b.v1) * weight.y + float2(c.u1, c.v1) * weight.z;
			const float4 ca = float4(a.colour & 255, (a.colour >> 8) & 255, (a.colour >> 16) & 255, a.colour >> 24), cb = float4(b.colour & 255, (b.colour >> 8) & 255, (b.colour >> 16) & 255, b.colour >> 24), cc = float4(c.colour & 255, (c.colour >> 8) & 255, (c.colour >> 16) & 255, c.colour >> 24);
			input.Paint = (ca * weight.x + cb * weight.y + cc * weight.z) / 255.0;
			input.Tint = float4(r.red, r.green, r.blue, r.chance);
			// What one pixel covers on the surface, and on its texture.
			const float3 e1 = mul((float3x3)out34, pb - pa), e2 = mul((float3x3)out34, pc - pa);
			float3 wideX, wideY;
			if (bounce == 0)
			{
				const float3 straight = toward / dot(toward, view.ahead), stepX = view.right * (1.4 * view.tangent / view.size.x), stepY = -view.up * (1.4 * view.tangent / view.size.x);
				const float way = far * dot(toward, view.ahead), slope = min(dot(straight, plain), -1e-3);
				wideX = way * (stepX - straight * (dot(stepX, plain) / slope));
				wideY = way * (stepY - straight * (dot(stepY, plain) / slope));
			}
			else
			{
				around(plain, wideX, wideY);
				wideX *= 0.03 * far;
				wideY *= 0.03 * far;
			}
			const float d00 = dot(e1, e1), d01 = dot(e1, e2), d11 = dot(e2, e2), whole = max(d00 * d11 - d01 * d01, 1e-20);
			const float2 px = float2(dot(wideX, e1), dot(wideX, e2)), py = float2(dot(wideY, e1), dot(wideY, e2));
			input.UV0X = ((ub - ua) * (d11 * px.x - d01 * px.y) + (uc - ua) * (d00 * px.y - d01 * px.x)) / whole;
			input.UV0Y = ((ub - ua) * (d11 * py.x - d01 * py.y) + (uc - ua) * (d00 * py.y - d01 * py.x)) / whole;
			// Unreal's axes: x east, y south, z up.
			input.Position = where.xzy;
			input.PositionX = wideX.xzy;
			input.PositionY = wideY.xzy;
			input.VertexNormal = n.xzy;
			input.ToEye = -toward.xzy;
			input.Depth = bounce == 0 ? far * dot(toward, view.ahead) : max(far, 30.0);
			input.Time = view.time;
			input.Weather = view.weather;
			Shade(faces[r.firstFace + face], r.photo, input, o);
			float3 bent = n;
			if (o.world) bent = normalize(o.Normal.xzy);
			else if (abs(o.Normal.x) + abs(o.Normal.y) > 1e-4)
			{
				const float2 u1 = ub - ua, u2 = uc - ua;
				const float turn = u1.x * u2.y - u1.y * u2.x;
				float3 t = (e1 * u2.y - e2 * u1.y) * sign(turn), s = (e2 * u1.x - e1 * u2.x) * sign(turn);
				t = normalize(t - n * dot(n, t) + 1e-9); s = normalize(s - n * dot(n, s) + 1e-9);
				bent = normalize(t * o.Normal.x + s * o.Normal.y + n * o.Normal.z);
			}
			if (dot(bent, -toward) > 0.02) n = bent;
		}
		if (bounce == 0) { albedo[id.xy] += float4(saturate(o.Base + 0.04 * o.Specular), 0); facing[id.xy] += float4(n, 0); }
		total += share * o.Emissive;
		const float3 v = -toward, base = saturate(o.Base), f0 = lerp((0.08 * o.Specular).xxx, base, o.Metallic);
		const float rough = max(o.Roughness, wander), alpha = max(rough * rough, 0.002);
		const float3 start = where + plain * (0.002 + 1e-4 * length(where - view.eye) * 0.2);

		// The sun is a disc of half a degree.
		const float3 sun = normalize(view.sun + onCosine(view.sun, dice.pair()) * view.sunSize * dice.next());
		if (dot(n, sun) > 0.0 && dot(plain, sun) > 0.0 && any(view.sunLight > 0.0) && open(start, sun, 60000.0)) total += share * respond(v, sun, n, base, f0, max(alpha, 0.01), o.Metallic) * view.sunLight;

		// One lamp out of all, near ones more often than not.
		if (view.lampCount > 0)
		{
			const uint pick = min(uint(dice.next() * view.lampCount), view.lampCount - 1);
			const Lamp lamp = lamps[pick];
			const float3 way = lamp.place - start;
			const float d2 = dot(way, way), d = sqrt(d2);
			const float3 l = way / d;
			const float cone = lamp.spread > 0.0 ? smoothstep(lamp.spread, 1.0, l.y) : 1.0;
			if (d < 90.0 && cone > 0.0 && dot(n, l) > 0.0 && open(start, l, d - 0.35)) total += share * respond(v, l, n, base, f0, max(alpha, 0.02), o.Metallic) * lamp.colour * (lamp.power * cone / max(d2, 0.25)) * view.lampCount;
		}

		// Where the light goes next.
		const float3 fresnel = f0 + (max((1.0 - rough).xxx, f0) - f0) * pow(1.0 - saturate(dot(n, v)), 5.0);
		const float3 matt = base * (1.0 - o.Metallic) * (1.0 - fresnel);
		const float shine = dot(fresnel, float3(0.33)), dull = dot(matt, float3(0.33)), odds = clamp(shine / max(shine + dull, 1e-4), 0.08, 0.95);
		if (dice.next() < odds)
		{
			const float3 h = onFacets(v, n, alpha, dice.pair());
			toward = reflect(-v, h);
			share *= (f0 + (1.0 - f0) * pow(1.0 - saturate(dot(v, h)), 5.0)) * shadowed(saturate(dot(n, toward)) + 1e-4, alpha) / odds;
			mirrored = true;
		}
		else
		{
			toward = onCosine(n, dice.pair());
			share *= matt * o.Occlusion / (1.0 - odds);
			mirrored = false;
			wander = max(wander, 0.35);
		}
		if (dot(toward, plain) <= 0.0 || !all(isfinite(share))) break;
		from = start;
		if (bounce > 1)
		{
			const float stay = min(max(share.x, max(share.y, share.z)) + 0.05, 1.0);
			if (dice.next() > stay) break;
			share /= stay;
		}
	}
	total = min(total, 60000.0);
	if (all(isfinite(total))) light[id.xy] += float4(total, 1.0);
}

// Modified copy of three.js SunLightShadow (MIT): explicit cascade split, fixed caster ceiling, tighter cascades, and far shadows of the still
// scenery kept from one picture to the next. The sharp cascade follows every picture. The far one is made of a kept image of what never moves,
// drawn again piece by piece as the car advances, to which every picture adds what moves.
import {
	Frustum,
	LightShadow,
	Matrix4,
	OrthographicCamera,
	Vector3,
	Vector4,
	WebGPUCoordinateSystem
} from 'three';
import { VIEW, LAYER, PARTS } from './view.js';

const _lightOrientationMatrix = /*@__PURE__*/ new Matrix4();
const _viewToLightMatrix = /*@__PURE__*/ new Matrix4();
const _lightDirection = /*@__PURE__*/ new Vector3();
const _up = /*@__PURE__*/ new Vector3();
const _center = /*@__PURE__*/ new Vector3();
const _near = /*@__PURE__*/ new Vector3();
const _at = /*@__PURE__*/ new Vector3();

const _nearCorners = [
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3()
];

const _farCorners = [
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3()
];

const _cascadeCorners = [
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3(),
	/*@__PURE__*/ new Vector3()
];

// must match the cascade count in the sun shadow shader chunks

const _cascadeCount = 2;

// fraction of each cascade's depth range that blends into the next cascade

const _cascadeFade = 0.1;

/**
 * Represents the shadow configuration of {@link SunLight}, using two
 * cascaded shadow maps (CSM).
 *
 * The shadow camera projection is fitted automatically to slices of the view
 * frustum, up to a distance of `camera.far` (or the view camera's far plane,
 * whichever is smaller), and adjacent cascades blend into each other over a
 * small depth range. `camera.left/right/top/bottom` are ignored.
 *
 * The default `mapSize` is `1024x1024` per cascade.
 *
 * @augments LightShadow
 * @three_import import { SunLightShadow } from 'three/addons/lights/SunLightShadow.js';
 */
class SunLightShadow extends LightShadow {

	/**
	 * Constructs a new sun light shadow.
	 */
	constructor( renderer = null ) {

		super( new OrthographicCamera( - 5, 5, 5, - 5, 0.5, 500 ) );

		/**
		 * This flag can be used for type testing.
		 *
		 * @type {boolean}
		 * @readonly
		 * @default true
		 */
		this.isSunLightShadow = true;

		this.mapSize.set( 1024, 1024 );
		this.split = 18; // metres covered by the sharp cascade
		this.ceiling = 140; // how far casters may sit towards the sun

		this._cameras = [];
		this._matrices = [];
		this._frustums = [];
		this._cascadeSplits = new Array( _cascadeCount + 1 ).fill( 0 );

		// per cascade ( begin, end, fade start ) view depths, consumed by the renderer

		this._cascadeData = [];

		this._viewportCount = _cascadeCount;
		this._frameExtents.set( 2, 1 );

		for ( let i = 0; i < _cascadeCount; i ++ ) {

			this._cameras.push( new OrthographicCamera() );
			this._matrices.push( new Matrix4() );
			this._frustums.push( new Frustum() );
			this._cascadeData.push( new Vector4() );

		}

		while ( this._viewports.length < _cascadeCount ) this._viewports.push( new Vector4() );

		this.camera.layers.enable( LAYER.CAST );
		this.kept = renderer ? new Kept( this, renderer ) : null;

	}

	/**
	 * Returns the shadow camera of the given cascade.
	 *
	 * @param {number} [cascadeIndex=0] - The cascade index.
	 * @return {OrthographicCamera} The shadow camera.
	 */
	getCamera( cascadeIndex = 0 ) {

		return this._cameras[ cascadeIndex ];

	}

	/**
	 * Returns the shadow matrix of the given cascade.
	 *
	 * @param {number} [cascadeIndex=0] - The cascade index.
	 * @return {Matrix4} The shadow matrix.
	 */
	getMatrix( cascadeIndex = 0 ) {

		return this._matrices[ cascadeIndex ];

	}

	/**
	 * Returns the shadow camera frustum of the given cascade. Used internally by
	 * the renderer to cull objects.
	 *
	 * @param {number} [cascadeIndex=0] - The cascade index.
	 * @return {Frustum} The shadow camera frustum.
	 */
	getFrustum( cascadeIndex = 0 ) {

		// asked right before a cascade is drawn

		VIEW.shade = cascadeIndex === 0 ? 'near' : 'live';
		this.camera.layers.mask = cascadeIndex === 0 ? 1 | 1 << LAYER.CAST | 1 << LAYER.NEAR : 1 | 1 << LAYER.CAST;
		if ( cascadeIndex === 1 && this.kept ) this.kept.lay();
		return this._frustums[ cascadeIndex ];

	}

	/**
	 * Update the matrices for the cascade cameras and shadows, used internally
	 * by the renderer.
	 *
	 * @param {Light} light - The light for which the shadow is being rendered.
	 * @param {Camera} viewCamera - The camera the scene is rendered with.
	 */
	updateMatrices( light, viewCamera ) {

		if ( viewCamera === undefined ) return;

		// inset the cascade viewports so shadow filtering cannot read across atlas tiles

		const insetX = Math.min( 0.25, ( Math.ceil( this.radius ) + 1 ) / this.mapSize.x );
		const insetY = Math.min( 0.25, ( Math.ceil( this.radius ) + 1 ) / this.mapSize.y );

		for ( let i = 0; i < _cascadeCount; i ++ ) {

			this._viewports[ i ].set( i + insetX, insetY, 1 - 2 * insetX, 1 - 2 * insetY );

		}

		const resolutionX = this.mapSize.x * ( 1 - 2 * insetX );
		const resolutionY = this.mapSize.y * ( 1 - 2 * insetY );
		const resolution = Math.min( resolutionX, resolutionY );

		const camera = this.camera;
		const cameraNear = viewCamera.near;
		const cameraFar = Math.max( cameraNear + 1e-6, Math.min( camera.far, viewCamera.far ) );

		// practical split scheme: the average of uniform and logarithmic splits

		const splits = this._cascadeSplits;
		splits[ 0 ] = cameraNear;

		for ( let i = 1; i < _cascadeCount; i ++ ) {

			splits[ i ] = Math.min( this.split, cameraFar * 0.5 );

		}

		splits[ _cascadeCount ] = cameraFar;

		_lightDirection.setFromMatrixPosition( light.matrixWorld ).negate().normalize();

		_up.set( 0, 1, 0 );
		if ( Math.abs( _up.dot( _lightDirection ) ) > 0.99 ) _up.set( 0, 0, 1 );

		_lightOrientationMatrix.lookAt( _center.set( 0, 0, 0 ), _lightDirection, _up );
		_viewToLightMatrix.copy( _lightOrientationMatrix ).transpose().multiply( viewCamera.matrixWorld );

		// view frustum corners in light space; the rotation preserves distances,
		// so the cascades can be fitted and snapped directly in this space

		const zNear = viewCamera.reversedDepth ? 1 : ( viewCamera.coordinateSystem === WebGPUCoordinateSystem ? 0 : - 1 );
		const inverseProjectionMatrix = viewCamera.projectionMatrixInverse;

		let globalMaxZ = - Infinity;

		for ( let i = 0; i < 4; i ++ ) {

			const x = i === 0 || i === 1 ? 1 : - 1;
			const y = i === 0 || i === 3 ? 1 : - 1;

			const nearCorner = _nearCorners[ i ].set( x, y, zNear ).applyMatrix4( inverseProjectionMatrix );
			const farCorner = _farCorners[ i ];

			if ( viewCamera.isPerspectiveCamera === true ) {

				farCorner.copy( nearCorner ).multiplyScalar( cameraFar / cameraNear );

			} else {

				farCorner.set( nearCorner.x, nearCorner.y, - cameraFar );

			}

			nearCorner.applyMatrix4( _viewToLightMatrix );
			farCorner.applyMatrix4( _viewToLightMatrix );

			globalMaxZ = Math.max( globalMaxZ, nearCorner.z, farCorner.z );

		}

		// raise the ceiling one shadow range towards the light so casters outside
		// the view frustum still cast into it

		globalMaxZ += this.ceiling;

		const shadowNear = camera.near;

		for ( let i = 0; i < _cascadeCount; i ++ ) {

			// each cascade covers the fade band of the previous one so both can be sampled while blending

			const cascadeNear = i === 0 ? splits[ 0 ] : this._cascadeData[ i - 1 ].z;
			const cascadeFar = splits[ i + 1 ];
			const fadeStart = cascadeFar - _cascadeFade * ( cascadeFar - splits[ i ] );

			this._cascadeData[ i ].set( i === 0 ? - 1e10 : cascadeNear, cascadeFar, fadeStart, 0 );

			// smallest sphere around the cascade slice, for a rotation-stable projection. Its radius moves by steps,
			// so that the texels keep their size while the field of view breathes with the speed

			_center.set( 0, 0, 0 );
			let minZ = Infinity;
			const nearAlpha = ( cascadeNear - cameraNear ) / ( cameraFar - cameraNear );
			const farAlpha = ( cascadeFar - cameraNear ) / ( cameraFar - cameraNear );

			for ( let j = 0; j < 4; j ++ ) {

				_cascadeCorners[ j * 2 ].lerpVectors( _nearCorners[ j ], _farCorners[ j ], nearAlpha );
				_cascadeCorners[ j * 2 + 1 ].lerpVectors( _nearCorners[ j ], _farCorners[ j ], farAlpha );
				_near.add( _cascadeCorners[ j * 2 ] );
				_center.add( _cascadeCorners[ j * 2 + 1 ] );

			}

			_near.multiplyScalar( 1 / 4 );
			_center.multiplyScalar( 1 / 4 );
			const depth = _center.distanceTo( _near );
			const wide = _center.distanceToSquared( _cascadeCorners[ 1 ] ), slim = _near.distanceToSquared( _cascadeCorners[ 0 ] );
			_center.lerp( _near, depth > 1e-6 ? Math.max( 0, ( 1 + ( slim - wide ) / ( depth * depth ) ) / 2 ) : 0 );
			_near.set( 0, 0, 0 );

			let radiusSq = 0;

			for ( let j = 0; j < 8; j ++ ) {

				radiusSq = Math.max( radiusSq, _cascadeCorners[ j ].distanceToSquared( _center ) );
				minZ = Math.min( minZ, _cascadeCorners[ j ].z );

			}

			const step = i === 0 ? 0.5 : 6;
			let radius = Math.ceil( Math.sqrt( radiusSq ) / step ) * step;

			// what the kept image has to cover this time

			if ( i === 1 && this.kept ) { this.kept.want( _center, radius, minZ, globalMaxZ, _lightDirection, _lightOrientationMatrix ); this._cameras[ 1 ].copy( this.kept.camera, false ); this._cameras[ 1 ].updateMatrixWorld(); this._updateMatrix( this._cameras[ 1 ], this._matrices[ 1 ], this._frustums[ 1 ], this._viewports[ 1 ] ); continue; }

			// snap to the texel grid to avoid shimmering when the view camera moves

			if ( resolution > 1 ) {

				// pad by half a texel so snapping cannot clip a frustum corner
				radius /= 1 - 1 / resolution;
				const texelSizeX = 2 * radius / resolutionX;
				const texelSizeY = 2 * radius / resolutionY;
				_center.x = Math.round( _center.x / texelSizeX ) * texelSizeX;
				_center.y = Math.round( _center.y / texelSizeY ) * texelSizeY;

			}

			// place the near plane at the caster ceiling

			_center.z = globalMaxZ + shadowNear;
			_center.applyMatrix4( _lightOrientationMatrix );

			const cascadeCamera = this._cameras[ i ];
			cascadeCamera.position.copy( _center );
			cascadeCamera.quaternion.setFromRotationMatrix( _lightOrientationMatrix );
			cascadeCamera.left = - radius;
			cascadeCamera.right = radius;
			cascadeCamera.top = radius;
			cascadeCamera.bottom = - radius;
			cascadeCamera.near = shadowNear;
			cascadeCamera.far = globalMaxZ - minZ + 2 * shadowNear;
			cascadeCamera.coordinateSystem = camera.coordinateSystem;
			cascadeCamera._reversedDepth = camera.reversedDepth;
			cascadeCamera.updateProjectionMatrix();
			cascadeCamera.updateMatrixWorld();

			this._updateMatrix( cascadeCamera, this._matrices[ i ], this._frustums[ i ], this._viewports[ i ] );

		}

	}

}

/**
 * Far shadows of the scenery that never moves. One image is in use while the next one is drawn, a part per picture, ahead of the car.
 * It borrows the shadow renderer of three.js: seen from there it is the shadow of a second light.
 */
class Kept {

	constructor( owner, renderer ) {

		this.owner = owner;
		this.renderer = renderer;
		this.on = true; // false: drawn whole for every picture, to compare
		this.images = [ 0, 1 ].map( () => ( { map: null, camera: new OrthographicCamera(), ok: false, x: 0, y: 0, r: 0, top: 0, low: 0, time: 0, eye: new Vector3(), sun: new Vector3() } ) );
		this.front = 0;
		this.next = 0; // part of the new image to draw, 0: none under way
		this.drawn = 0;
		this.time = 0;
		this.speed = new Vector3();
		this.was = new Vector3();
		this.asked = { x: 0, y: 0, r: 1, top: 0, low: 0, turn: new Matrix4(), sun: new Vector3(), eye: new Vector3() };
		this.shadow = Object.assign( new LightShadow( new OrthographicCamera() ), { getFrustum: () => { VIEW.shade = 'still'; return this.shadow._frustum; }, updateMatrices() {} } );
		this.shadow.camera.layers.mask = 1 << LAYER.STILL;
		this.light = { shadow: this.shadow, name: 'kept' };

		const own = renderer.shadowMap.render;
		renderer.shadowMap.render = ( lights, scene, camera ) => {

			const map = renderer.shadowMap;
			if ( map.needsUpdate && lights.some( ( l ) => l.shadow === owner ) ) this.refresh( own, lights.find( ( l ) => l.shadow === owner ), scene, camera );
			own.call( map, lights, scene, camera );
			VIEW.shade = '';

		};

	}

	get camera() { return this.images[ this.front ].camera; }

	/** dt: seconds since the last picture. */
	step( dt ) { this.time += dt; this.dt = dt; }

	/** Something has changed in the scenery. */
	stale() { for ( const i of this.images ) i.ok = false; this.next = 0; }

	/** What the picture needs, in the turned space of the light. */
	want( c, r, low, top, sun, turn ) { const a = this.asked; a.x = c.x; a.y = c.y; a.r = r; a.low = low; a.top = top; a.sun.copy( sun ); a.turn.copy( turn ); }

	covers( i, slack ) { const a = this.asked, m = i.r - a.r - slack; return i.ok && Math.abs( a.x - i.x ) <= m && Math.abs( a.y - i.y ) <= m && a.low >= i.low && a.top <= i.top; }

	aim( i, lead ) {

		const a = this.asked, size = this.owner.mapSize.x, inset = 1 - 2 * Math.min( 0.25, ( Math.ceil( this.owner.radius ) + 1 ) / size ), r = i.r = Math.ceil( a.r * 1.07 / 6 ) * 6, t = 2 * r / ( size * inset ), v = this.speed, m = ( r - a.r ) * 0.6, lx = Math.max( - m, Math.min( m, v.x * lead ) ), ly = Math.max( - m, Math.min( m, v.y * lead ) );
		i.x = Math.round( ( a.x + lx ) / t ) * t; i.y = Math.round( ( a.y + ly ) / t ) * t; i.top = a.top + 24; i.low = a.low - 24; i.sun.copy( a.sun ); i.eye.copy( VIEW.eye ); i.time = this.time; i.ok = false;
		const c = i.camera; c.position.set( i.x, i.y, i.top + this.owner.camera.near ).applyMatrix4( a.turn ); c.quaternion.setFromRotationMatrix( a.turn ); c.left = c.bottom = - r; c.right = c.top = r; c.near = this.owner.camera.near; c.far = i.top - i.low + 2 * c.near; c.coordinateSystem = this.owner.camera.coordinateSystem; c._reversedDepth = this.owner.camera.reversedDepth; c.updateProjectionMatrix(); c.updateMatrixWorld();

	}

	/** Draws parts of an image. */
	draw( own, i, from, to, light, scene, camera ) {

		const S = this.shadow, R = this.renderer, clear = R.clear, o = this.owner; S.mapSize.copy( o.mapSize ); S.radius = o.radius; S.camera.copy( i.camera, false ); S.camera.layers.mask = 1 << LAYER.STILL; S.camera._reversedDepth = i.camera._reversedDepth; S.camera.updateMatrixWorld(); S._frustum.setFromProjectionMatrix( _viewToLightMatrix.multiplyMatrices( i.camera.projectionMatrix, i.camera.matrixWorldInverse ), i.camera.coordinateSystem, i.camera.reversedDepth );
		const e = Math.min( 0.25, ( Math.ceil( o.radius ) + 1 ) / o.mapSize.x ); S._viewports[ 0 ].set( e, e, 1 - 2 * e, 1 - 2 * e ); S.map = i.map; VIEW.part[ 0 ] = from; VIEW.part[ 1 ] = to;
		if ( from > 0 ) R.clear = () => {}; // the parts add up
		try { R.shadowMap.needsUpdate = true; own.call( R.shadowMap, [ this.light ], scene, camera ); } finally { if ( from > 0 ) R.clear = clear; R.shadowMap.needsUpdate = true; }
		i.map = S.map; this.drawn += to - from;

	}

	refresh( own, light, scene, camera ) {

		const o = this.owner, dt = this.dt || 0, a = this.asked; o.camera._reversedDepth = this.renderer.state.buffers.depth.getReversed(); o.updateMatrices( light, camera );
		if ( dt > 0 && this.was.z === 1 ) { const k = Math.min( 1, dt * 6 ), vx = ( a.x - this.was.x ) / dt, vy = ( a.y - this.was.y ) / dt; if ( Math.hypot( vx, vy ) < 400 ) { this.speed.x += ( vx - this.speed.x ) * k; this.speed.y += ( vy - this.speed.y ) * k; } } this.was.set( a.x, a.y, 1 ); this.dt = 0;
		let f = this.images[ this.front ]; const b = this.images[ 1 - this.front ], size = o.mapSize.x, fits = ( i ) => i.map && i.map.width === size && i.sun.dot( a.sun ) > 0.99995, usable = this.on && fits( f ) && this.covers( f, 0 );
		if ( ! usable ) { this.aim( f, 0.15 ); if ( f.map && f.map.width !== size ) { f.map.dispose(); f.map = null; } this.draw( own, f, 0, PARTS, light, scene, camera ); f.ok = true; this.next = 0; }
		else {

			const v = Math.hypot( this.speed.x, this.speed.y ), moved = f.eye.distanceTo( VIEW.eye ), age = this.time - f.time, turned = f.sun.dot( a.sun ) < 0.999999;
			if ( this.next === 0 && ( ! this.covers( f, Math.min( f.r * 0.05, 1 + v * 0.16 ) ) || moved > 12 || age > ( turned ? 0.25 : 1 ) ) ) { this.aim( b, 0.12 + ( v > 1 ? Math.min( 0.3, 8 / v ) : 0 ) ); if ( b.map && b.map.width !== size ) { b.map.dispose(); b.map = null; } this.next = 1; }
			if ( this.next > 0 ) { const from = this.next - 1, to = Math.min( PARTS, from + ( dt > 1 / 80 ? 2 : 1 ) ); this.draw( own, b, from, to, light, scene, camera ); this.next = to + 1; if ( to === PARTS ) { b.ok = true; this.next = 0; if ( this.covers( b, 0 ) ) this.front = 1 - this.front; } }

		}
		this.f = this.images[ this.front ];

	}

	/** Lays the kept image under the moving casters of this picture. */
	lay() {

		const R = this.renderer, gl = R.getContext(), from = this.f?.map, to = this.owner.map; if ( ! from || ! to ) return; const s = this.owner.mapSize.x, fb = ( t ) => R.properties.get( t ).__webglFramebuffer;
		gl.bindFramebuffer( gl.READ_FRAMEBUFFER, fb( from ) ); gl.blitFramebuffer( 0, 0, s, s, s, 0, 2 * s, s, gl.DEPTH_BUFFER_BIT, gl.NEAREST ); gl.bindFramebuffer( gl.READ_FRAMEBUFFER, fb( to ) );

	}

	dispose() { for ( const i of this.images ) { i.map?.dispose(); i.map = null; i.ok = false; } this.next = 0; }

}

export { SunLightShadow };

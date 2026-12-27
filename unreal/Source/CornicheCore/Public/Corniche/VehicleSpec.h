// Everything that makes one car different from another. Values marked (published) come from the manufacturer or the press kit; the others are estimates,
// chosen inside the usual range for this class of car and checked by Tests/Core against the published performance figures.
#pragma once

#include "Corniche/Tyre.h"

namespace corniche
{
enum WheelIndex : int { FL = 0, FR = 1, RL = 2, RR = 3 };
inline constexpr int kWheels = 4;
inline constexpr bool isFront(int wheel) { return wheel < 2; }
inline constexpr bool isLeft(int wheel) { return (wheel & 1) == 0; }
/** +1 on the left side, -1 on the right. */
inline constexpr Real sideOf(int wheel) { return isLeft(wheel) ? 1.0 : -1.0; }

enum class DriveMode : unsigned char { Comfort, Sport, Track };
inline constexpr std::size_t kModes = 3;

struct EngineSpec
{
	Table<20> fullTorque;            // Nm over rpm, throttle wide open
	Real idleRpm = 800.0;
	Real limiterRpm = 7000.0;
	Real inertia = 0.25;             // crankshaft, flywheel or converter pump, accessories, kg m²
	int cylinders = 8;
	Real displacementLitres = 4.0;
	/** Mechanical friction and pumping with the throttle shut, Nm = a + b n + c n², n in thousands of rpm. */
	Real frictionA = 20.0, frictionB = 6.0, frictionC = 1.1;
	bool turbo = false;
	Real atmosphericShare = 1.0;     // share of the full torque available before the turbos deliver
	Real spoolAt1500 = 1.0, spoolAt5000 = 0.22; // seconds
	Real intakeLag = 0.045;          // seconds
	/** Direction of the crankshaft along the car: +1 when its angular momentum points forward. 0 = ignore the reaction on the body. */
	Real crankAxis = -1.0;
};

enum class LaunchDevice : unsigned char { DryClutch, TorqueConverter };

struct GearboxSpec
{
	std::array<Real, 8> ratios{};
	int gears = 7;
	Real reverse = 3.0;
	Real finalDrive = 3.5;
	LaunchDevice device = LaunchDevice::DryClutch;
	Real clutchCapacity = 1200.0;    // Nm
	Real inputInertia = 0.06, outputInertia = 0.05;
	Real efficiency = 0.93;          // gearbox, final drive and joints together
	/** True for a box that hands the torque over between two clutches, false for a box that opens the drive for a moment. */
	bool powerShift = false;
	std::array<Real, kModes> shiftTime{0.25, 0.12, 0.05}; // seconds
	Real shaftStiffness = 1300.0;    // Nm/rad at the gearbox output
	Real shaftDamping = 10.0;        // Nm s/rad
	Real converterStallTorqueRatio = 2.0;
	Real converterCapacity = 0.0;    // Nm per (rad/s)² at stall
};

struct DrivelineSpec
{
	/** Share of the gearbox torque sent to the front axle by the centre differential. 0 when the front is driven through a coupling only. */
	Real frontShare = 0.0;
	/** Self-locking centre differential: highest share for the front and for the rear, and preload in Nm at the axles. */
	Real centreFrontMax = 0.0, centreRearMax = 1.0, centrePreload = 0.0;
	/** Front axle driven through a multi-plate coupling: highest torque it can carry, Nm at the axle. */
	Real couplingTorque = 0.0;
	/** Speed of the front axle at which the coupling has no slip, as a share of the rear axle speed: makes up for wheels of different sizes. */
	Real couplingRatio = 1.0;
	Real rearLockPreload = 0.0, rearLockDrive = 0.0, rearLockCoast = 0.0; // Nm, share of axle torque
	Real frontLockPreload = 0.0, frontLockDrive = 0.0;
	/** Torque vectoring at the rear: largest difference between the two wheels, Nm. */
	Real vectoringTorque = 0.0;
};

struct AxleSpec
{
	TyreSpec tyre;
	Real x = 1.3;                    // metres ahead of the centre of mass
	Real track = 1.65;
	Real unsprungMass = 45.0;        // per wheel, kg
	Real springRate = 40000.0;       // at the wheel, N/m
	Real antiRollRate = 20000.0;     // at the wheel, N per metre of travel difference
	Real bumpDamping = 2600.0, reboundDamping = 4200.0; // at the wheel, N s/m, below the knee
	Real damperKnee = 0.13;          // m/s
	Real damperHighSpeedShare = 0.38;
	Real bumpTravel = 0.075, droopTravel = 0.085; // metres
	Real rollCentre = 0.06;          // metres above the road
	Real antiBrake = 0.08, antiDrive = 0.06; // vertical newtons through the links per newton of longitudinal force
	Real camber = -1.0 * kDeg;       // negative when the top leans inwards
	Real camberGain = -18.0 * kDeg;  // per metre of bump travel
	Real toe = 0.05 * kDeg;          // positive toe-in, per wheel
	Real bumpSteer = 0.0;            // rad of toe-in per metre of bump travel
	Real rollSteerCompliance = 0.0;  // rad per kN of lateral force: rubber bushes
	Real brakeTorque = 4000.0;       // per wheel at full pressure and nominal pad friction, Nm
	Real discMass = 9.0;             // kg
	Real discArea = 0.30;            // m² exposed to the air
	bool carbonCeramic = false;
	Real maxSteer = 0.0;             // rad
	Real mechanicalTrail = 0.0;      // metres
};

struct AeroSpec
{
	Real dragArea = 0.70;            // Cd A, m²
	Real downforceFront = 0.0, downforceRear = 0.0; // Cl A of each axle, m², positive presses down
	/** Active aerodynamics: values with the flaps open. Equal to the ones above when the car has none. */
	Real dragAreaOpen = 0.70, downforceFrontOpen = 0.0, downforceRearOpen = 0.0;
	bool active = false;
	/** Share of the rear downforce that active aerodynamics can move to the inner wheel in a bend. */
	Real vectoring = 0.0;
	Real sideArea = 1.9;             // Cy A per radian, m²
	Real yawMomentArm = 0.12;        // metres ahead of the centre of mass where the side force acts
};

struct AssistSpec
{
	Real absSlip = 0.12;
	std::array<Real, kModes> tcsSlip{0.05, 0.09, 0.13};
	std::array<Real, kModes> escSideSlip{4.0 * kDeg, 7.0 * kDeg, 11.0 * kDeg};
	Real launchRpm = 3500.0;
	Real launchSlip = 0.10;
};

/** A box in the axes of the car, metres from the point of the road between the axles. */
struct Block
{
	Vec3 low{}, high{};
};

/** What matters once the car lies in the sea. */
struct WaterSpec
{
	Real solids = 0.70;              // m³ of metal, plastics, glass and fuel: the mass of each divided by its density
	Block hold;                      // cabin and boot: the part of the body that keeps its air for a while
	Real air = 2.5;                  // m³ of it
	Real gaps = 0.015;               // m² through which the water runs in with everything shut: seals of the doors, vents
	Vec3 intake{};                   // where the engine takes its air
};

struct VehicleSpec
{
	const char* name = "";
	Real mass = 1700.0;              // ready to drive with a driver, kg
	Real cgHeight = 0.46;
	Real frontWeight = 0.45;         // share of the weight on the front axle at rest
	Real wheelbase = 2.70;
	Vec3 inertia{520.0, 2100.0, 2300.0}; // roll, pitch, yaw, kg m²
	std::array<AxleSpec, 2> axles;   // front, rear
	Real rearSteerLow = 0.0, rearSteerHigh = 0.0; // rad, against the front wheels at low speed, with them at high speed
	Real steeringRatio = 14.0;       // steering wheel over road wheels
	Real speedLimit = 0.0;           // m/s, electronic limiter, 0 = none
	EngineSpec engine;
	GearboxSpec gearbox;
	DrivelineSpec driveline;
	AeroSpec aero;
	AssistSpec assists;
	std::array<Real, kModes> damperScale{0.75, 1.0, 1.3};
	std::array<Block, 3> hull;       // what hits walls and lies in the water: flanks, nose and tail, roof
	WaterSpec water;

	/** Angle of the rear wheels for a full turn of the steering, rad, positive in the same direction as the front. */
	Real rearSteerAt(Real speed) const { return mix(-rearSteerLow, rearSteerHigh, smoothStep(17.0, 31.0, std::abs(speed))); }
	const AxleSpec& axleOf(int wheel) const { return axles[isFront(wheel) ? 0 : 1]; }
	Real staticLoad(int wheel) const { return 0.5 * mass * kGravity * (isFront(wheel) ? frontWeight : 1.0 - frontWeight); }
	Real sprungMass() const { return mass - 2.0 * (axles[0].unsprungMass + axles[1].unsprungMass); }
};

/** Audi RS6 Avant C8: 4.0 V8 twin turbo, 8-speed automatic with converter, quattro with self-locking centre differential. */
CORNICHECORE_API VehicleSpec makeRS6();
/** Lamborghini Aventador SVJ: 6.5 V12, 7-speed single-clutch gearbox, four-wheel drive with front coupling, rear steering, active aerodynamics. */
CORNICHECORE_API VehicleSpec makeSVJ();
} // namespace corniche

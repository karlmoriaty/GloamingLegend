// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// C ABI surface over Jolt Physics for GloamingLegend (M13).
// The managed wrapper src/GloamingLegend.Physics/JoltNative.cs mirrors these exports.

#include <Jolt/Jolt.h>

#include <Jolt/RegisterTypes.h>
#include <Jolt/Core/Factory.h>
#include <Jolt/Core/TempAllocator.h>
#include <Jolt/Core/JobSystemSingleThreaded.h>
#include <Jolt/Physics/PhysicsSystem.h>
#include <Jolt/Physics/Body/BodyCreationSettings.h>
#include <Jolt/Physics/Body/BodyInterface.h>
#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Constraints/Constraint.h>
#include <Jolt/Physics/Constraints/DistanceConstraint.h>
#include <Jolt/Physics/Constraints/HingeConstraint.h>
#include <Jolt/Physics/Constraints/PointConstraint.h>
#include <Jolt/Physics/Constraints/SixDOFConstraint.h>
#include <Jolt/Physics/Constraints/SliderConstraint.h>
#include <Jolt/Physics/Collision/RayCast.h>
#include <Jolt/Physics/Collision/CastResult.h>
#include <Jolt/Physics/Collision/ContactListener.h>
#include <Jolt/Physics/Collision/NarrowPhaseQuery.h>
#include <Jolt/Physics/Collision/Shape/SubShapeIDPair.h>
#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/Shape/CapsuleShape.h>
#include <Jolt/Physics/Collision/Shape/ConvexHullShape.h>
#include <Jolt/Physics/Collision/Shape/MeshShape.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <Jolt/Physics/Collision/Shape/PlaneShape.h>

#include <algorithm>
#include <cmath>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <mutex>
#include <unordered_set>
#include <vector>

#if defined(__EMSCRIPTEN__)
#include <emscripten/emscripten.h>
#define GJ_EXPORT extern "C" EMSCRIPTEN_KEEPALIVE
#elif defined(_WIN32)
#define GJ_EXPORT extern "C" __declspec(dllexport)
#else
#define GJ_EXPORT extern "C" __attribute__((visibility("default")))
#endif

using namespace JPH;

namespace {

constexpr uint32_t kCollisionLayerCount = 32;
constexpr ObjectLayer kLayerNonMovingBase = 32;
constexpr uint32_t kObjectLayerCount = kCollisionLayerCount * 2;
constexpr uint kMaxBodies = 4096;
constexpr uint kMaxBodyPairs = 8192;
constexpr uint kMaxContactConstraints = 4096;
constexpr size_t kMaxContactEventsPerStep = 256;
constexpr int kShapeBox = 0;
constexpr int kShapeSphere = 1;
constexpr int kShapeCapsule = 2;
constexpr int kShapePlane = 3;
constexpr int kShapeConvexHull = 4;
constexpr int kShapeMesh = 5;
constexpr int kMaxConvexHullPoints = 256;
constexpr int kMotionStatic = 0;
constexpr int kMotionDynamic = 1;
constexpr int kMotionKinematic = 2;

thread_local char g_last_error[512] = "";

void set_error(const char *inFormat, ...) {
    va_list args;
    va_start(args, inFormat);
    vsnprintf(g_last_error, sizeof(g_last_error), inFormat, args);
    va_end(args);
}

void trace_silent(const char *, ...) {}

std::once_flag g_register_once;

struct BroadPhaseTable final : public BroadPhaseLayerInterface {
	BroadPhaseLayer mObjectToBroadPhase[kObjectLayerCount];
	BroadPhaseTable() {
		for (uint32_t layer = 0; layer < kObjectLayerCount; ++layer) {
			mObjectToBroadPhase[layer] = BroadPhaseLayer(layer >= kLayerNonMovingBase ? 0 : 1);
		}
	}
	uint GetNumBroadPhaseLayers() const override { return 2; }
	BroadPhaseLayer GetBroadPhaseLayer(ObjectLayer inLayer) const override { return mObjectToBroadPhase[inLayer]; }
#if defined(JPH_EXTERNAL_PROFILE) || defined(JPH_PROFILE_ENABLED)
	const char *GetBroadPhaseLayerName(BroadPhaseLayer inLayer) const override {
		return ((BroadPhaseLayer::Type)inLayer) == 0 ? "NON_MOVING" : "MOVING";
	}
#endif
};

struct ObjectVsBroadPhaseFilter final : public ObjectVsBroadPhaseLayerFilter {
	bool ShouldCollide(ObjectLayer inLayer1, BroadPhaseLayer inLayer2) const override {
		if (inLayer1 >= kLayerNonMovingBase) return ((BroadPhaseLayer::Type)inLayer2) == 1;
		return true;
	}
};

struct CollisionMasks {
	uint32_t mMasks[kCollisionLayerCount];
	CollisionMasks() { Reset(); }
	void Reset() {
		for (uint32_t index = 0; index < kCollisionLayerCount; ++index) mMasks[index] = 0xFFFFFFFFu;
	}
	void Set(uint32_t inLayerA, uint32_t inLayerB, bool inCollide) {
		if (inCollide) {
			mMasks[inLayerA] |= (1u << inLayerB);
			mMasks[inLayerB] |= (1u << inLayerA);
		} else {
			mMasks[inLayerA] &= ~(1u << inLayerB);
			mMasks[inLayerB] &= ~(1u << inLayerA);
		}
	}
	bool CanCollide(uint32_t inLayerA, uint32_t inLayerB) const {
		return ((mMasks[inLayerA] >> inLayerB) & 1u) != 0 && ((mMasks[inLayerB] >> inLayerA) & 1u) != 0;
	}
};

struct ObjectPairFilter final : public ObjectLayerPairFilter {
	const CollisionMasks *mMasks;
	explicit ObjectPairFilter(const CollisionMasks *inMasks) : mMasks(inMasks) {}
	bool ShouldCollide(ObjectLayer inLayer1, ObjectLayer inLayer2) const override {
		return mMasks->CanCollide(inLayer1 & (kCollisionLayerCount - 1), inLayer2 & (kCollisionLayerCount - 1));
	}
};

struct RayLayerMaskFilter final : public ObjectLayerFilter {
	uint32_t mMask;
	explicit RayLayerMaskFilter(uint32_t inMask) : mMask(inMask) {}
	bool ShouldCollide(ObjectLayer inLayer) const override {
		if (inLayer >= kLayerNonMovingBase) return (mMask & 1u) != 0;
		return (mMask & 2u) != 0;
	}
};

struct CollisionLayerMaskFilter final : public ObjectLayerFilter {
	uint32_t mMask;
	explicit CollisionLayerMaskFilter(uint32_t inMask) : mMask(inMask) {}
	bool ShouldCollide(ObjectLayer inLayer) const override { return (mMask & (1u << (inLayer & (kCollisionLayerCount - 1)))) != 0; }
};

struct ConstraintEntry {
    Ref<Constraint> mConstraint;
    uint32 mBody1 = 0;
    uint32 mBody2 = 0;
};

struct TriggerEvent {
	int32_t mType;
	int32_t mBodyA;
	int32_t mBodyB;
};

struct ContactEvent {
	int32_t mType;
	int32_t mBodyA;
	int32_t mBodyB;
	float mPoint[3];
	float mNormal[3];
	float mPenetration;
	float mLinearImpulse[3];
};

struct TriggerContactListener final : public ContactListener {
	const std::unordered_set<uint32_t> *mSensors = nullptr;
	std::vector<TriggerEvent> *mEvents = nullptr;
	std::vector<ContactEvent> *mContactEvents = nullptr;

	TriggerContactListener(const std::unordered_set<uint32_t> *inSensors, std::vector<TriggerEvent> *inEvents, std::vector<ContactEvent> *inContactEvents)
		: mSensors(inSensors), mEvents(inEvents), mContactEvents(inContactEvents) {}

	bool is_sensor_pair(uint32_t inA, uint32_t inB) const {
		return mSensors->count(inA) != 0 || mSensors->count(inB) != 0;
	}

	void push_contact(uint32_t inA, uint32_t inB, const ContactManifold &inManifold, int32_t inType) {
		if (mContactEvents->size() >= kMaxContactEventsPerStep) return;
		ContactEvent event{};
		event.mType = inType;
		event.mBodyA = static_cast<int32_t>(inA);
		event.mBodyB = static_cast<int32_t>(inB);
		const RVec3 point = inManifold.mRelativeContactPointsOn1.size() > 0 ? inManifold.GetWorldSpaceContactPointOn1(0) : inManifold.mBaseOffset;
		event.mPoint[0] = static_cast<float>(point.GetX());
		event.mPoint[1] = static_cast<float>(point.GetY());
		event.mPoint[2] = static_cast<float>(point.GetZ());
		event.mNormal[0] = inManifold.mWorldSpaceNormal.GetX();
		event.mNormal[1] = inManifold.mWorldSpaceNormal.GetY();
		event.mNormal[2] = inManifold.mWorldSpaceNormal.GetZ();
		event.mPenetration = inManifold.mPenetrationDepth;
		mContactEvents->push_back(event);
	}

	void OnContactAdded(const Body &inBody1, const Body &inBody2, const ContactManifold &inManifold, ContactSettings &ioSettings) override {
		uint32_t a = inBody1.GetID().GetIndexAndSequenceNumber();
		uint32_t b = inBody2.GetID().GetIndexAndSequenceNumber();
		if (is_sensor_pair(a, b)) {
			mEvents->push_back({0, static_cast<int32_t>(a), static_cast<int32_t>(b)});
			return;
		}
		ioSettings.mReportContactSolved = true;
		push_contact(a, b, inManifold, 0);
	}

	void OnContactPersisted(const Body &inBody1, const Body &inBody2, const ContactManifold &inManifold, ContactSettings &ioSettings) override {
		uint32_t a = inBody1.GetID().GetIndexAndSequenceNumber();
		uint32_t b = inBody2.GetID().GetIndexAndSequenceNumber();
		if (is_sensor_pair(a, b)) {
			mEvents->push_back({2, static_cast<int32_t>(a), static_cast<int32_t>(b)});
			return;
		}
		ioSettings.mReportContactSolved = true;
		push_contact(a, b, inManifold, 1);
	}

	void OnContactSolved(const Body &inBody1, const Body &inBody2, const SolvedContactManifold &inManifold) override {
		uint32_t a = inBody1.GetID().GetIndexAndSequenceNumber();
		uint32_t b = inBody2.GetID().GetIndexAndSequenceNumber();
		if (is_sensor_pair(a, b) || mContactEvents->size() >= kMaxContactEventsPerStep) return;
		ContactEvent event{};
		event.mType = 3;
		event.mBodyA = static_cast<int32_t>(a);
		event.mBodyB = static_cast<int32_t>(b);
		event.mPoint[0] = static_cast<float>(inManifold.mFrictionPoint.GetX());
		event.mPoint[1] = static_cast<float>(inManifold.mFrictionPoint.GetY());
		event.mPoint[2] = static_cast<float>(inManifold.mFrictionPoint.GetZ());
		event.mNormal[0] = inManifold.mWorldSpaceNormal.GetX();
		event.mNormal[1] = inManifold.mWorldSpaceNormal.GetY();
		event.mNormal[2] = inManifold.mWorldSpaceNormal.GetZ();
		event.mLinearImpulse[0] = inManifold.mLinearImpulse.GetX();
		event.mLinearImpulse[1] = inManifold.mLinearImpulse.GetY();
		event.mLinearImpulse[2] = inManifold.mLinearImpulse.GetZ();
		mContactEvents->push_back(event);
	}

	void OnContactRemoved(const SubShapeIDPair &inSubShapePair) override {
		uint32_t a = inSubShapePair.GetBody1ID().GetIndexAndSequenceNumber();
		uint32_t b = inSubShapePair.GetBody2ID().GetIndexAndSequenceNumber();
		if (is_sensor_pair(a, b)) {
			mEvents->push_back({1, static_cast<int32_t>(a), static_cast<int32_t>(b)});
			return;
		}
		if (mContactEvents->size() >= kMaxContactEventsPerStep) return;
		ContactEvent event{};
		event.mType = 2;
		event.mBodyA = static_cast<int32_t>(a);
		event.mBodyB = static_cast<int32_t>(b);
		mContactEvents->push_back(event);
	}
};

struct World {
	TempAllocatorImpl mTemp;
	JobSystemSingleThreaded mJobs;
	BroadPhaseTable mBroadPhase;
	ObjectVsBroadPhaseFilter mObjectVsBroadPhase;
	CollisionMasks mCollisionMasks;
	ObjectPairFilter mObjectPair;
	std::unordered_set<uint32_t> mSensorBodies;
	std::vector<TriggerEvent> mTriggerEvents;
	std::vector<ContactEvent> mContactEvents;
	TriggerContactListener mTriggerListener;
	PhysicsSystem mPhysics;
	std::vector<ConstraintEntry> mConstraints;

	World(float inGx, float inGy, float inGz)
		: mTemp(16 * 1024 * 1024), mJobs(1024), mObjectPair(&mCollisionMasks), mTriggerListener(&mSensorBodies, &mTriggerEvents, &mContactEvents) {
		mPhysics.Init(kMaxBodies, 0, kMaxBodyPairs, kMaxContactConstraints, mBroadPhase, mObjectVsBroadPhase, mObjectPair);
		mPhysics.SetGravity(Vec3(inGx, inGy, inGz));
		mPhysics.SetContactListener(&mTriggerListener);
	}

    void removeConstraintsForBody(uint32 inBodyId) {
        for (ConstraintEntry &entry : mConstraints) {
            if (entry.mConstraint != nullptr && (entry.mBody1 == inBodyId || entry.mBody2 == inBodyId)) {
                mPhysics.RemoveConstraint(entry.mConstraint);
                entry.mConstraint = nullptr;
            }
        }
    }

    ~World() {
        for (ConstraintEntry &entry : mConstraints) {
            if (entry.mConstraint != nullptr) {
                mPhysics.RemoveConstraint(entry.mConstraint);
                entry.mConstraint = nullptr;
            }
        }
        BodyInterface &bodies = mPhysics.GetBodyInterface();
        BodyIDVector ids;
        mPhysics.GetBodies(ids);
        for (const BodyID &id : ids) {
            bodies.RemoveBody(id);
            bodies.DestroyBody(id);
        }
    }
};

bool valid_world(const World *inWorld) {
    if (inWorld == nullptr) {
        set_error("world handle is null");
        return false;
    }
    return true;
}

Quat sanitize_quat(const float *inQuat) {
    if (inQuat == nullptr) return Quat::sIdentity();
    Quat q(inQuat[0], inQuat[1], inQuat[2], inQuat[3]);
    if (!std::isfinite(q.GetX()) || !std::isfinite(q.GetY()) || !std::isfinite(q.GetZ()) || !std::isfinite(q.GetW()) || q.LengthSq() < 1e-8f) {
        return Quat::sIdentity();
    }
    return q.Normalized();
}

int32_t add_body_from_shape(World *inWorld, const ShapeSettings::ShapeResult &inResult, int32_t inShape, int32_t inMotion, const float *inPosition, const float *inRotation, float inFriction, float inRestitution, int32_t inCollisionLayer, int32_t inIsSensor) {
    if (!valid_world(inWorld)) return -1;
    if (inCollisionLayer < 0 || inCollisionLayer >= static_cast<int32_t>(kCollisionLayerCount)) {
        set_error("collision layer must be within 0..31");
        return -1;
    }
    if (inIsSensor != 0 && inIsSensor != 1) {
        set_error("sensor flag must be 0 or 1");
        return -1;
    }
    if (inIsSensor == 1 && inShape == kShapePlane) {
        set_error("plane bodies cannot be sensors");
        return -1;
    }
    if (inPosition == nullptr) {
        set_error("body position is required");
        return -1;
    }
    for (int index = 0; index < 3; ++index) {
        if (!std::isfinite(inPosition[index])) {
            set_error("body position must be finite");
            return -1;
        }
    }
    if (!std::isfinite(inFriction) || inFriction < 0.0f || !std::isfinite(inRestitution) || inRestitution < 0.0f || inRestitution > 1.0f) {
        set_error("friction must be >= 0 and restitution within [0, 1]");
        return -1;
    }
    if (inShape == kShapeMesh && inMotion != kMotionStatic) {
        set_error("mesh bodies must be static");
        return -1;
    }
    if (inResult.HasError()) {
        set_error("shape creation failed: %s", inResult.GetError().c_str());
        return -1;
    }
    EMotionType motion = EMotionType::Static;
    ObjectLayer layer = static_cast<ObjectLayer>(kLayerNonMovingBase + static_cast<ObjectLayer>(inCollisionLayer));
    if (inShape == kShapePlane || inMotion == kMotionStatic) {
        motion = EMotionType::Static;
    } else if (inMotion == kMotionDynamic) {
        motion = EMotionType::Dynamic;
        layer = static_cast<ObjectLayer>(inCollisionLayer);
    } else if (inMotion == kMotionKinematic) {
        motion = EMotionType::Kinematic;
        layer = static_cast<ObjectLayer>(inCollisionLayer);
    } else {
        set_error("unknown motion type %d", inMotion);
        return -1;
    }
    ShapeRefC shape = inResult.Get();
    BodyCreationSettings settings(shape, RVec3(inPosition[0], inPosition[1], inPosition[2]), sanitize_quat(inRotation), motion, layer);
    settings.mFriction = inFriction;
    settings.mRestitution = inRestitution;
    settings.mAllowSleeping = true;
    settings.mIsSensor = inIsSensor == 1;
    BodyInterface &bodies = inWorld->mPhysics.GetBodyInterface();
    BodyID id = bodies.CreateAndAddBody(settings, motion == EMotionType::Static ? EActivation::DontActivate : EActivation::Activate);
    if (id.IsInvalid()) {
        set_error("Jolt refused to create the body (capacity %u)", kMaxBodies);
        return -1;
    }
    if (inIsSensor == 1) {
        inWorld->mSensorBodies.insert(id.GetIndexAndSequenceNumber());
    }
    return static_cast<int32_t>(id.GetIndexAndSequenceNumber());
}

} // namespace

GJ_EXPORT uint32_t gj_version() {
    return 1;
}

GJ_EXPORT const char *gj_last_error() {
    return g_last_error;
}

GJ_EXPORT void *gj_world_create(float inGx, float inGy, float inGz) {
    std::call_once(g_register_once, []() {
        RegisterDefaultAllocator();
        Trace = trace_silent;
        Factory::sInstance = new Factory();
        RegisterTypes();
    });
    if (!std::isfinite(inGx) || !std::isfinite(inGy) || !std::isfinite(inGz)) {
        set_error("gravity must be finite");
        return nullptr;
    }
    World *world = new (std::nothrow) World(inGx, inGy, inGz);
    if (world == nullptr) {
        set_error("failed to allocate Jolt world");
        return nullptr;
    }
    return world;
}

GJ_EXPORT void gj_world_destroy(void *inWorld) {
    delete static_cast<World *>(inWorld);
}

GJ_EXPORT int32_t gj_world_set_solver_settings(void *inWorld, int32_t inVelocitySteps, int32_t inPositionSteps, float inBaumgarte, float inSpeculativeContactDistance, float inPenetrationSlop, float inMinVelocityForRestitution, float inTimeBeforeSleep, float inPointVelocitySleepThreshold) {
	World *world = static_cast<World *>(inWorld);
	if (!valid_world(world)) return 0;
	if (inVelocitySteps < 1 || inVelocitySteps > 64 || inPositionSteps < 0 || inPositionSteps > 32) {
		set_error("solver steps must satisfy 1 <= velocitySteps <= 64 and 0 <= positionSteps <= 32");
		return 0;
	}
	if (!std::isfinite(inBaumgarte) || inBaumgarte < 0.0f || inBaumgarte > 1.0f
		|| !std::isfinite(inSpeculativeContactDistance) || inSpeculativeContactDistance < 0.0f || inSpeculativeContactDistance > 1.0f
		|| !std::isfinite(inPenetrationSlop) || inPenetrationSlop < 0.0f || inPenetrationSlop > 1.0f
		|| !std::isfinite(inMinVelocityForRestitution) || inMinVelocityForRestitution < 0.0f || inMinVelocityForRestitution > 100.0f
		|| !std::isfinite(inTimeBeforeSleep) || inTimeBeforeSleep < 0.0f || inTimeBeforeSleep > 60.0f
		|| !std::isfinite(inPointVelocitySleepThreshold) || inPointVelocitySleepThreshold < 0.0f || inPointVelocitySleepThreshold > 10.0f) {
		set_error("solver parameter out of range");
		return 0;
	}
	PhysicsSettings settings = world->mPhysics.GetPhysicsSettings();
	settings.mNumVelocitySteps = static_cast<uint>(inVelocitySteps);
	settings.mNumPositionSteps = static_cast<uint>(inPositionSteps);
	settings.mBaumgarte = inBaumgarte;
	settings.mSpeculativeContactDistance = inSpeculativeContactDistance;
	settings.mPenetrationSlop = inPenetrationSlop;
	settings.mMinVelocityForRestitution = inMinVelocityForRestitution;
	settings.mTimeBeforeSleep = inTimeBeforeSleep;
	settings.mPointVelocitySleepThreshold = inPointVelocitySleepThreshold;
	world->mPhysics.SetPhysicsSettings(settings);
	return 1;
}

GJ_EXPORT void gj_world_set_gravity(void *inWorld, float inGx, float inGy, float inGz) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world) || !std::isfinite(inGx) || !std::isfinite(inGy) || !std::isfinite(inGz)) {
        set_error("invalid gravity or world");
        return;
    }
    world->mPhysics.SetGravity(Vec3(inGx, inGy, inGz));
    BodyIDVector ids;
    world->mPhysics.GetBodies(ids);
    if (!ids.empty()) {
        world->mPhysics.GetBodyInterface().ActivateBodies(ids.data(), static_cast<int>(ids.size()));
    }
}

GJ_EXPORT void gj_world_step(void *inWorld, float inDeltaTime) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return;
    if (!std::isfinite(inDeltaTime) || inDeltaTime <= 0.0f || inDeltaTime > 0.25f) {
        set_error("delta time must be within (0, 0.25]");
        return;
    }
	world->mTriggerEvents.clear();
	world->mContactEvents.clear();
	world->mPhysics.Update(inDeltaTime, 1, &world->mTemp, &world->mJobs);
}

GJ_EXPORT int32_t gj_world_get_contact_events(void *inWorld, int32_t *outTypes, int32_t *outBodyA, int32_t *outBodyB, float *outPoints, float *outNormals, float *outPenetrations, float *outImpulses, int32_t inMaxEvents) {
	World *world = static_cast<World *>(inWorld);
	if (!valid_world(world)) return 0;
	if (inMaxEvents < 0 || (inMaxEvents > 0 && (outTypes == nullptr || outBodyA == nullptr || outBodyB == nullptr || outPoints == nullptr || outNormals == nullptr || outPenetrations == nullptr || outImpulses == nullptr))) {
		set_error("contact event buffers are required");
		return 0;
	}
	int32_t count = std::min(static_cast<int32_t>(world->mContactEvents.size()), inMaxEvents);
	for (int32_t index = 0; index < count; ++index) {
		const ContactEvent &event = world->mContactEvents[static_cast<size_t>(index)];
		outTypes[index] = event.mType;
		outBodyA[index] = event.mBodyA;
		outBodyB[index] = event.mBodyB;
		for (int axis = 0; axis < 3; ++axis) {
			outPoints[index * 3 + axis] = event.mPoint[axis];
			outNormals[index * 3 + axis] = event.mNormal[axis];
			outImpulses[index * 3 + axis] = event.mLinearImpulse[axis];
		}
		outPenetrations[index] = event.mPenetration;
	}
	world->mContactEvents.clear();
	return count;
}

GJ_EXPORT int32_t gj_world_get_trigger_events(void *inWorld, int32_t *outTypes, int32_t *outBodyA, int32_t *outBodyB, int32_t inMaxEvents) {
	World *world = static_cast<World *>(inWorld);
	if (!valid_world(world)) return 0;
	if (inMaxEvents < 0 || (inMaxEvents > 0 && (outTypes == nullptr || outBodyA == nullptr || outBodyB == nullptr))) {
		set_error("trigger event buffers are required");
		return 0;
	}
	int32_t count = std::min(static_cast<int32_t>(world->mTriggerEvents.size()), inMaxEvents);
	for (int32_t index = 0; index < count; ++index) {
		outTypes[index] = world->mTriggerEvents[static_cast<size_t>(index)].mType;
		outBodyA[index] = world->mTriggerEvents[static_cast<size_t>(index)].mBodyA;
		outBodyB[index] = world->mTriggerEvents[static_cast<size_t>(index)].mBodyB;
	}
	world->mTriggerEvents.clear();
	return count;
}

GJ_EXPORT int32_t gj_world_reset_collision_groups(void *inWorld) {
	World *world = static_cast<World *>(inWorld);
	if (!valid_world(world)) return 0;
	world->mCollisionMasks.Reset();
	BodyIDVector ids;
	world->mPhysics.GetBodies(ids);
	if (!ids.empty()) {
		world->mPhysics.GetBodyInterface().ActivateBodies(ids.data(), static_cast<int>(ids.size()));
	}
	return 1;
}

GJ_EXPORT int32_t gj_world_set_collision_group(void *inWorld, int32_t inLayerA, int32_t inLayerB, int32_t inCollide) {
	World *world = static_cast<World *>(inWorld);
	if (!valid_world(world)) return 0;
	if (inLayerA < 0 || inLayerA >= static_cast<int32_t>(kCollisionLayerCount) || inLayerB < 0 || inLayerB >= static_cast<int32_t>(kCollisionLayerCount)) {
		set_error("collision layer must be within 0..31");
		return 0;
	}
	world->mCollisionMasks.Set(static_cast<uint32_t>(inLayerA), static_cast<uint32_t>(inLayerB), inCollide != 0);
	BodyIDVector ids;
	world->mPhysics.GetBodies(ids);
	if (!ids.empty()) {
		world->mPhysics.GetBodyInterface().ActivateBodies(ids.data(), static_cast<int>(ids.size()));
	}
	return 1;
}

GJ_EXPORT int32_t gj_world_add_body(void *inWorld, int32_t inShape, const float *inParams, int32_t inMotion, const float *inPosition, const float *inRotation, float inFriction, float inRestitution, int32_t inCollisionLayer, int32_t inIsSensor) {
    World *world = static_cast<World *>(inWorld);
	if (!valid_world(world)) return -1;
	if (inCollisionLayer < 0 || inCollisionLayer >= static_cast<int32_t>(kCollisionLayerCount)) {
		set_error("collision layer must be within 0..31");
		return -1;
	}
	if (inIsSensor != 0 && inIsSensor != 1) {
		set_error("sensor flag must be 0 or 1");
		return -1;
	}
	if (inIsSensor == 1 && inShape == kShapePlane) {
		set_error("plane bodies cannot be sensors");
		return -1;
	}
	if (inParams == nullptr || inPosition == nullptr) {
		set_error("shape params and position are required");
		return -1;
	}
    for (int index = 0; index < 3; ++index) {
        if (!std::isfinite(inPosition[index])) {
            set_error("body position must be finite");
            return -1;
        }
    }
    if (!std::isfinite(inFriction) || inFriction < 0.0f || !std::isfinite(inRestitution) || inRestitution < 0.0f || inRestitution > 1.0f) {
        set_error("friction must be >= 0 and restitution within [0, 1]");
        return -1;
    }
    ShapeSettings::ShapeResult result;
    switch (inShape) {
        case kShapeBox: {
            if (!(inParams[0] > 0.0f) || !(inParams[1] > 0.0f) || !(inParams[2] > 0.0f)) {
                set_error("box half extents must be positive");
                return -1;
            }
            BoxShapeSettings settings(Vec3(inParams[0], inParams[1], inParams[2]));
            result = settings.Create();
            break;
        }
        case kShapeSphere: {
            if (!(inParams[0] > 0.0f)) {
                set_error("sphere radius must be positive");
                return -1;
            }
            SphereShapeSettings settings(inParams[0]);
            result = settings.Create();
            break;
        }
        case kShapeCapsule: {
            if (!(inParams[0] > 0.0f) || !(inParams[1] > 0.0f)) {
                set_error("capsule radius and half height of cylinder must be positive");
                return -1;
            }
            CapsuleShapeSettings settings(inParams[1], inParams[0]);
            result = settings.Create();
            break;
        }
        case kShapePlane: {
            PlaneShapeSettings settings(Plane(Vec3::sAxisY(), 0.0f));
            result = settings.Create();
            break;
        }
        default:
            set_error("unknown shape type %d", inShape);
            return -1;
    }
    if (result.HasError()) {
        set_error("shape creation failed: %s", result.GetError().c_str());
        return -1;
    }
	EMotionType motion = EMotionType::Static;
	ObjectLayer layer = static_cast<ObjectLayer>(kLayerNonMovingBase + static_cast<ObjectLayer>(inCollisionLayer));
	if (inShape == kShapePlane || inMotion == kMotionStatic) {
		motion = EMotionType::Static;
	} else if (inMotion == kMotionDynamic) {
		motion = EMotionType::Dynamic;
		layer = static_cast<ObjectLayer>(inCollisionLayer);
	} else if (inMotion == kMotionKinematic) {
		motion = EMotionType::Kinematic;
		layer = static_cast<ObjectLayer>(inCollisionLayer);
	} else {
        set_error("unknown motion type %d", inMotion);
        return -1;
    }
    ShapeRefC shape = result.Get();
    BodyCreationSettings settings(shape, RVec3(inPosition[0], inPosition[1], inPosition[2]), sanitize_quat(inRotation), motion, layer);
	settings.mFriction = inFriction;
	settings.mRestitution = inRestitution;
	settings.mAllowSleeping = true;
	settings.mIsSensor = inIsSensor == 1;
	BodyInterface &bodies = world->mPhysics.GetBodyInterface();
	BodyID id = bodies.CreateAndAddBody(settings, motion == EMotionType::Static ? EActivation::DontActivate : EActivation::Activate);
	if (id.IsInvalid()) {
		set_error("Jolt refused to create the body (capacity %u)", kMaxBodies);
		return -1;
	}
	if (inIsSensor == 1) {
		world->mSensorBodies.insert(id.GetIndexAndSequenceNumber());
	}
	return static_cast<int32_t>(id.GetIndexAndSequenceNumber());
}

GJ_EXPORT int32_t gj_world_add_convex_hull_body(void *inWorld, const float *inPoints, int32_t inPointCount, int32_t inMotion, const float *inPosition, const float *inRotation, float inFriction, float inRestitution, int32_t inCollisionLayer, int32_t inIsSensor) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return -1;
    if (inPoints == nullptr) {
        set_error("convex hull points are required");
        return -1;
    }
    if (inPointCount < 4 || inPointCount > kMaxConvexHullPoints) {
        set_error("convex hull requires between 4 and %d points", kMaxConvexHullPoints);
        return -1;
    }
    std::vector<Vec3> points;
    points.reserve(static_cast<size_t>(inPointCount));
    for (int32_t index = 0; index < inPointCount; ++index) {
        const float *point = inPoints + index * 3;
        if (!std::isfinite(point[0]) || !std::isfinite(point[1]) || !std::isfinite(point[2])) {
            set_error("convex hull points must be finite");
            return -1;
        }
        points.push_back(Vec3(point[0], point[1], point[2]));
    }
    ConvexHullShapeSettings settings(points.data(), inPointCount);
    ShapeSettings::ShapeResult result = settings.Create();
    return add_body_from_shape(world, result, kShapeConvexHull, inMotion, inPosition, inRotation, inFriction, inRestitution, inCollisionLayer, inIsSensor);
}

GJ_EXPORT int32_t gj_world_add_mesh_body(void *inWorld, const float *inVertices, int32_t inVertexCount, const int32_t *inIndices, int32_t inIndexCount, int32_t inMotion, const float *inPosition, const float *inRotation, float inFriction, float inRestitution, int32_t inCollisionLayer, int32_t inIsSensor) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return -1;
    if (inVertices == nullptr || inIndices == nullptr) {
        set_error("mesh vertices and indices are required");
        return -1;
    }
    if (inVertexCount < 3) {
        set_error("mesh requires at least 3 vertices");
        return -1;
    }
    if (inIndexCount < 3 || inIndexCount % 3 != 0) {
        set_error("mesh indices must contain a positive multiple of 3 entries");
        return -1;
    }
    VertexList vertices;
    vertices.reserve(static_cast<size_t>(inVertexCount));
    for (int32_t index = 0; index < inVertexCount; ++index) {
        const float *vertex = inVertices + index * 3;
        if (!std::isfinite(vertex[0]) || !std::isfinite(vertex[1]) || !std::isfinite(vertex[2])) {
            set_error("mesh vertices must be finite");
            return -1;
        }
        vertices.push_back(Float3(vertex[0], vertex[1], vertex[2]));
    }
    IndexedTriangleList triangles;
    triangles.reserve(static_cast<size_t>(inIndexCount / 3));
    for (int32_t index = 0; index < inIndexCount; index += 3) {
        const int32_t i0 = inIndices[index];
        const int32_t i1 = inIndices[index + 1];
        const int32_t i2 = inIndices[index + 2];
        if (i0 < 0 || i0 >= inVertexCount || i1 < 0 || i1 >= inVertexCount || i2 < 0 || i2 >= inVertexCount) {
            set_error("mesh index out of range");
            return -1;
        }
        if (i0 == i1 || i1 == i2 || i0 == i2) {
            set_error("mesh triangle indices must be distinct");
            return -1;
        }
        triangles.push_back(IndexedTriangle(static_cast<uint32>(i0), static_cast<uint32>(i1), static_cast<uint32>(i2), 0));
    }
    MeshShapeSettings settings(std::move(vertices), std::move(triangles));
    ShapeSettings::ShapeResult result = settings.Create();
    return add_body_from_shape(world, result, kShapeMesh, inMotion, inPosition, inRotation, inFriction, inRestitution, inCollisionLayer, inIsSensor);
}

GJ_EXPORT int32_t gj_world_remove_body(void *inWorld, int32_t inBodyId) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return 0;
    BodyInterface &bodies = world->mPhysics.GetBodyInterface();
    BodyID id(static_cast<uint32>(inBodyId));
    if (!bodies.IsAdded(id)) return 0;
	world->removeConstraintsForBody(id.GetIndexAndSequenceNumber());
	world->mSensorBodies.erase(id.GetIndexAndSequenceNumber());
	bodies.RemoveBody(id);
	bodies.DestroyBody(id);
	return 1;
}

GJ_EXPORT int32_t gj_world_set_linear_velocity(void *inWorld, int32_t inBodyId, float inX, float inY, float inZ) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return 0;
    if (!std::isfinite(inX) || !std::isfinite(inY) || !std::isfinite(inZ)) {
        set_error("velocity must be finite");
        return 0;
    }
    BodyInterface &bodies = world->mPhysics.GetBodyInterface();
    BodyID id(static_cast<uint32>(inBodyId));
    if (!bodies.IsAdded(id)) return 0;
    bodies.SetLinearVelocity(id, Vec3(inX, inY, inZ));
    bodies.ActivateBody(id);
    return 1;
}

GJ_EXPORT int32_t gj_world_apply_impulse(void *inWorld, int32_t inBodyId, float inX, float inY, float inZ) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return 0;
    if (!std::isfinite(inX) || !std::isfinite(inY) || !std::isfinite(inZ)) {
        set_error("impulse must be finite");
        return 0;
    }
    BodyInterface &bodies = world->mPhysics.GetBodyInterface();
    BodyID id(static_cast<uint32>(inBodyId));
    if (!bodies.IsAdded(id)) return 0;
    bodies.AddImpulse(id, Vec3(inX, inY, inZ));
    return 1;
}

GJ_EXPORT int32_t gj_world_set_angular_velocity(void *inWorld, int32_t inBodyId, float inX, float inY, float inZ) {
	World *world = static_cast<World *>(inWorld);
	if (!valid_world(world)) return 0;
	if (!std::isfinite(inX) || !std::isfinite(inY) || !std::isfinite(inZ)) {
		set_error("angular velocity must be finite");
		return 0;
	}
	BodyInterface &bodies = world->mPhysics.GetBodyInterface();
	BodyID id(static_cast<uint32>(inBodyId));
	if (!bodies.IsAdded(id)) return 0;
	bodies.SetAngularVelocity(id, Vec3(inX, inY, inZ));
	bodies.ActivateBody(id);
	return 1;
}

GJ_EXPORT int32_t gj_world_apply_torque(void *inWorld, int32_t inBodyId, float inX, float inY, float inZ) {
	World *world = static_cast<World *>(inWorld);
	if (!valid_world(world)) return 0;
	if (!std::isfinite(inX) || !std::isfinite(inY) || !std::isfinite(inZ)) {
		set_error("torque must be finite");
		return 0;
	}
	BodyInterface &bodies = world->mPhysics.GetBodyInterface();
	BodyID id(static_cast<uint32>(inBodyId));
	if (!bodies.IsAdded(id)) return 0;
	bodies.AddTorque(id, Vec3(inX, inY, inZ));
	return 1;
}

GJ_EXPORT int32_t gj_world_set_body_damping(void *inWorld, int32_t inBodyId, float inLinearDamping, float inAngularDamping) {
	World *world = static_cast<World *>(inWorld);
	if (!valid_world(world)) return 0;
	if (!std::isfinite(inLinearDamping) || !std::isfinite(inAngularDamping) || inLinearDamping < 0.0f || inAngularDamping < 0.0f || inLinearDamping > 100.0f || inAngularDamping > 100.0f) {
		set_error("damping must be within 0 and 100");
		return 0;
	}
	BodyInterface &bodies = world->mPhysics.GetBodyInterface();
	BodyID id(static_cast<uint32>(inBodyId));
	if (!bodies.IsAdded(id)) return 0;
	{
		BodyLockWrite lock(world->mPhysics.GetBodyLockInterface(), id);
		if (!lock.Succeeded()) return 0;
		MotionProperties *motion = lock.GetBody().GetMotionProperties();
		if (motion == nullptr) {
			set_error("static body has no motion properties");
			return 0;
		}
		motion->SetLinearDamping(inLinearDamping);
		motion->SetAngularDamping(inAngularDamping);
	}
	bodies.ActivateBody(id);
	return 1;
}

GJ_EXPORT int32_t gj_world_get_transform(void *inWorld, int32_t inBodyId, float *outPosition, float *outRotation) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world) || outPosition == nullptr || outRotation == nullptr) return 0;
    BodyInterface &bodies = world->mPhysics.GetBodyInterface();
    BodyID id(static_cast<uint32>(inBodyId));
    if (!bodies.IsAdded(id)) return 0;
    const RVec3 position = bodies.GetPosition(id);
    const Quat rotation = bodies.GetRotation(id);
    outPosition[0] = static_cast<float>(position.GetX());
    outPosition[1] = static_cast<float>(position.GetY());
    outPosition[2] = static_cast<float>(position.GetZ());
    outRotation[0] = rotation.GetX();
    outRotation[1] = rotation.GetY();
    outRotation[2] = rotation.GetZ();
    outRotation[3] = rotation.GetW();
    return 1;
}

GJ_EXPORT int32_t gj_world_get_linear_velocity(void *inWorld, int32_t inBodyId, float *outVelocity) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world) || outVelocity == nullptr) return 0;
    BodyInterface &bodies = world->mPhysics.GetBodyInterface();
    BodyID id(static_cast<uint32>(inBodyId));
    if (!bodies.IsAdded(id)) return 0;
    const Vec3 velocity = bodies.GetLinearVelocity(id);
    outVelocity[0] = velocity.GetX();
    outVelocity[1] = velocity.GetY();
    outVelocity[2] = velocity.GetZ();
    return 1;
}

GJ_EXPORT int32_t gj_world_is_active(void *inWorld, int32_t inBodyId) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return 0;
    BodyInterface &bodies = world->mPhysics.GetBodyInterface();
    BodyID id(static_cast<uint32>(inBodyId));
    if (!bodies.IsAdded(id)) return 0;
    return bodies.IsActive(id) ? 1 : 0;
}

GJ_EXPORT uint32_t gj_world_body_count(void *inWorld) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return 0;
    return world->mPhysics.GetNumBodies();
}

GJ_EXPORT int32_t gj_world_cast_ray(void *inWorld, const float *inOrigin, const float *inDirection, float inMaxDistance, uint32_t inLayerMask, float *outDistance, int32_t *outBodyId) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world) || inOrigin == nullptr || inDirection == nullptr) return 0;
    if (!std::isfinite(inMaxDistance) || inMaxDistance <= 0.0f) {
        set_error("max distance must be positive");
        return 0;
    }
    Vec3 direction(inDirection[0], inDirection[1], inDirection[2]);
    const float length_sq = direction.LengthSq();
    if (!std::isfinite(length_sq) || length_sq < 1e-12f) {
        set_error("ray direction must be non-zero");
        return 0;
    }
    direction = direction / std::sqrt(length_sq) * inMaxDistance;
    RayCastResult hit;
    RayLayerMaskFilter layer_filter(inLayerMask);
    const NarrowPhaseQuery &query = world->mPhysics.GetNarrowPhaseQuery();
    if (!query.CastRay(RRayCast(RVec3(inOrigin[0], inOrigin[1], inOrigin[2]), direction), hit, BroadPhaseLayerFilter(), layer_filter)) {
        return 0;
    }
    if (outDistance != nullptr) *outDistance = hit.mFraction * inMaxDistance;
    if (outBodyId != nullptr) *outBodyId = static_cast<int32_t>(hit.mBodyID.GetIndexAndSequenceNumber());
    return 1;
}

GJ_EXPORT int32_t gj_world_cast_ray_layers(void *inWorld, const float *inOrigin, const float *inDirection, float inMaxDistance, uint32_t inCollisionLayerMask, float *outDistance, int32_t *outBodyId) {
	World *world = static_cast<World *>(inWorld);
	if (!valid_world(world) || inOrigin == nullptr || inDirection == nullptr) return 0;
	if (!std::isfinite(inMaxDistance) || inMaxDistance <= 0.0f) {
		set_error("max distance must be positive");
		return 0;
	}
	for (int axis = 0; axis < 3; ++axis) {
		if (!std::isfinite(inOrigin[axis]) || !std::isfinite(inDirection[axis])) {
			set_error("ray origin and direction must be finite");
			return 0;
		}
	}
	Vec3 direction(inDirection[0], inDirection[1], inDirection[2]);
	const float length_sq = direction.LengthSq();
	if (length_sq < 1e-12f) {
		set_error("ray direction must be non-zero");
		return 0;
	}
	direction = direction / std::sqrt(length_sq) * inMaxDistance;
	RayCastResult hit;
	CollisionLayerMaskFilter layer_filter(inCollisionLayerMask);
	const NarrowPhaseQuery &query = world->mPhysics.GetNarrowPhaseQuery();
	if (!query.CastRay(RRayCast(RVec3(inOrigin[0], inOrigin[1], inOrigin[2]), direction), hit, BroadPhaseLayerFilter(), layer_filter)) {
		return 0;
	}
	if (outDistance != nullptr) *outDistance = hit.mFraction * inMaxDistance;
	if (outBodyId != nullptr) *outBodyId = static_cast<int32_t>(hit.mBodyID.GetIndexAndSequenceNumber());
	return 1;
}

GJ_EXPORT int32_t gj_world_move_kinematic(void *inWorld, int32_t inBodyId, const float *inPosition, const float *inRotation) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world) || inPosition == nullptr) return 0;
    BodyInterface &bodies = world->mPhysics.GetBodyInterface();
    BodyID id(static_cast<uint32>(inBodyId));
    if (!bodies.IsAdded(id)) return 0;
    bodies.MoveKinematic(id, RVec3(inPosition[0], inPosition[1], inPosition[2]), sanitize_quat(inRotation), 1.0f / 60.0f);
    return 1;
}

GJ_EXPORT int32_t gj_world_add_distance_constraint(void *inWorld, int32_t inBody1, int32_t inBody2, const float *inPoint1, const float *inPoint2, float inMinDistance, float inMaxDistance) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return -1;
    if (inPoint1 == nullptr || inPoint2 == nullptr) {
        set_error("constraint world points are required");
        return -1;
    }
    for (int axis = 0; axis < 3; ++axis) {
        if (!std::isfinite(inPoint1[axis]) || !std::isfinite(inPoint2[axis])) {
            set_error("constraint world points must be finite");
            return -1;
        }
    }
    if (!std::isfinite(inMinDistance) || !std::isfinite(inMaxDistance) || inMinDistance < 0.0f || inMaxDistance < inMinDistance) {
        set_error("distance limits must satisfy 0 <= min <= max");
        return -1;
    }
    if (inBody1 == inBody2) {
        set_error("distance constraint requires two different bodies");
        return -1;
    }
    const BodyLockInterface &lock_interface = world->mPhysics.GetBodyLockInterface();
    BodyID id1(static_cast<uint32>(inBody1));
    BodyID id2(static_cast<uint32>(inBody2));
    {
        BodyLockWrite lock1(lock_interface, id1);
        if (!lock1.Succeeded()) {
            set_error("constraint body %d does not exist", inBody1);
            return -1;
        }
        BodyLockWrite lock2(lock_interface, id2);
        if (!lock2.Succeeded()) {
            set_error("constraint body %d does not exist", inBody2);
            return -1;
        }
        DistanceConstraintSettings settings;
        settings.mSpace = EConstraintSpace::WorldSpace;
        settings.mPoint1 = RVec3(inPoint1[0], inPoint1[1], inPoint1[2]);
        settings.mPoint2 = RVec3(inPoint2[0], inPoint2[1], inPoint2[2]);
        settings.mMinDistance = inMinDistance;
        settings.mMaxDistance = inMaxDistance;
        Ref<Constraint> constraint = settings.Create(lock1.GetBody(), lock2.GetBody());
        world->mPhysics.AddConstraint(constraint);
        ConstraintEntry entry;
        entry.mConstraint = constraint;
        entry.mBody1 = id1.GetIndexAndSequenceNumber();
        entry.mBody2 = id2.GetIndexAndSequenceNumber();
        world->mConstraints.push_back(entry);
        return static_cast<int32_t>(world->mConstraints.size());
    }
}

GJ_EXPORT int32_t gj_world_add_distance_constraint_spring(void *inWorld, int32_t inBody1, int32_t inBody2, const float *inPoint1, const float *inPoint2, float inMinDistance, float inMaxDistance, float inSpringFrequency, float inSpringDamping) {
	World *world = static_cast<World *>(inWorld);
	if (!valid_world(world)) return -1;
	if (inPoint1 == nullptr || inPoint2 == nullptr) {
		set_error("constraint world points are required");
		return -1;
	}
	for (int axis = 0; axis < 3; ++axis) {
		if (!std::isfinite(inPoint1[axis]) || !std::isfinite(inPoint2[axis])) {
			set_error("constraint world points must be finite");
			return -1;
		}
	}
	if (!std::isfinite(inMinDistance) || !std::isfinite(inMaxDistance) || inMinDistance < 0.0f || inMaxDistance < inMinDistance) {
		set_error("distance limits must satisfy 0 <= min <= max");
		return -1;
	}
	if (!std::isfinite(inSpringFrequency) || inSpringFrequency <= 0.0f || inSpringFrequency > 100.0f || !std::isfinite(inSpringDamping) || inSpringDamping < 0.0f || inSpringDamping > 10.0f) {
		set_error("spring requires 0 < frequency <= 100 and 0 <= damping <= 10");
		return -1;
	}
	if (inBody1 == inBody2) {
		set_error("distance constraint requires two different bodies");
		return -1;
	}
	const BodyLockInterface &lock_interface = world->mPhysics.GetBodyLockInterface();
	BodyID id1(static_cast<uint32>(inBody1));
	BodyID id2(static_cast<uint32>(inBody2));
	{
		BodyLockWrite lock1(lock_interface, id1);
		if (!lock1.Succeeded()) {
			set_error("constraint body %d does not exist", inBody1);
			return -1;
		}
		BodyLockWrite lock2(lock_interface, id2);
		if (!lock2.Succeeded()) {
			set_error("constraint body %d does not exist", inBody2);
			return -1;
		}
		DistanceConstraintSettings settings;
		settings.mSpace = EConstraintSpace::WorldSpace;
		settings.mPoint1 = RVec3(inPoint1[0], inPoint1[1], inPoint1[2]);
		settings.mPoint2 = RVec3(inPoint2[0], inPoint2[1], inPoint2[2]);
		settings.mMinDistance = inMinDistance;
		settings.mMaxDistance = inMaxDistance;
		settings.mLimitsSpringSettings = SpringSettings(ESpringMode::FrequencyAndDamping, inSpringFrequency, inSpringDamping);
		Ref<Constraint> constraint = settings.Create(lock1.GetBody(), lock2.GetBody());
		world->mPhysics.AddConstraint(constraint);
		ConstraintEntry entry;
		entry.mConstraint = constraint;
		entry.mBody1 = id1.GetIndexAndSequenceNumber();
		entry.mBody2 = id2.GetIndexAndSequenceNumber();
		world->mConstraints.push_back(entry);
		return static_cast<int32_t>(world->mConstraints.size());
	}
}

GJ_EXPORT int32_t gj_world_add_six_dof_constraint(void *inWorld, int32_t inBody1, int32_t inBody2, const float *inPoint1, const float *inPoint2, const float *inAxisX, const float *inAxisY, const float *inAxisX2, const float *inAxisY2, const int32_t *inModes, const float *inMinLimits, const float *inMaxLimits, float inSpringFrequency, float inSpringDamping) {
	World *world = static_cast<World *>(inWorld);
	if (!valid_world(world)) return -1;
	if (inPoint1 == nullptr || inPoint2 == nullptr || inAxisX == nullptr || inAxisY == nullptr || inAxisX2 == nullptr || inAxisY2 == nullptr || inModes == nullptr || inMinLimits == nullptr || inMaxLimits == nullptr) {
		set_error("six dof constraint arguments are required");
		return -1;
	}
	for (int axis = 0; axis < 3; ++axis) {
		if (!std::isfinite(inPoint1[axis]) || !std::isfinite(inPoint2[axis]) || !std::isfinite(inAxisX[axis]) || !std::isfinite(inAxisY[axis]) || !std::isfinite(inAxisX2[axis]) || !std::isfinite(inAxisY2[axis])) {
			set_error("six dof points and axes must be finite");
			return -1;
		}
	}
	const bool hasSpring = inSpringFrequency != 0.0f || inSpringDamping != 0.0f;
	if (hasSpring && (!std::isfinite(inSpringFrequency) || inSpringFrequency <= 0.0f || inSpringFrequency > 100.0f || !std::isfinite(inSpringDamping) || inSpringDamping < 0.0f || inSpringDamping > 10.0f)) {
		set_error("six dof translation spring requires 0 < frequency <= 100 and 0 <= damping <= 10");
		return -1;
	}
	for (int axis = 0; axis < 6; ++axis) {
		if (inModes[axis] < 0 || inModes[axis] > 2) {
			set_error("six dof mode must be 0 (fixed), 1 (free) or 2 (limited)");
			return -1;
		}
		if (inModes[axis] == 2) {
			if (!std::isfinite(inMinLimits[axis]) || !std::isfinite(inMaxLimits[axis]) || inMinLimits[axis] > inMaxLimits[axis]) {
				set_error("six dof limited axis requires finite min <= max");
				return -1;
			}
			if (axis >= 3 && (inMinLimits[axis] < -JPH_PI - 1e-4f || inMaxLimits[axis] > JPH_PI + 1e-4f)) {
				set_error("six dof angular limits must be within [-pi, pi]");
				return -1;
			}
		}
	}
	Vec3 x(inAxisX[0], inAxisX[1], inAxisX[2]);
	Vec3 y(inAxisY[0], inAxisY[1], inAxisY[2]);
	if (x.Length() < 1e-6f || y.Length() < 1e-6f) {
		set_error("six dof frame axes must be non-zero");
		return -1;
	}
	x = x.Normalized();
	y = y - x * x.Dot(y);
	if (y.Length() < 1e-6f) {
		set_error("six dof frame axes must not be collinear");
		return -1;
	}
	y = y.Normalized();
	Vec3 x2(inAxisX2[0], inAxisX2[1], inAxisX2[2]);
	Vec3 y2(inAxisY2[0], inAxisY2[1], inAxisY2[2]);
	if (x2.Length() < 1e-6f || y2.Length() < 1e-6f) {
		set_error("six dof frame axes must be non-zero");
		return -1;
	}
	x2 = x2.Normalized();
	y2 = y2 - x2 * x2.Dot(y2);
	if (y2.Length() < 1e-6f) {
		set_error("six dof frame axes must not be collinear");
		return -1;
	}
	y2 = y2.Normalized();
	if (inBody1 == inBody2) {
		set_error("six dof constraint requires two different bodies");
		return -1;
	}
	const BodyLockInterface &lock_interface = world->mPhysics.GetBodyLockInterface();
	BodyID id1(static_cast<uint32>(inBody1));
	BodyID id2(static_cast<uint32>(inBody2));
	{
		BodyLockWrite lock1(lock_interface, id1);
		if (!lock1.Succeeded()) {
			set_error("constraint body %d does not exist", inBody1);
			return -1;
		}
		BodyLockWrite lock2(lock_interface, id2);
		if (!lock2.Succeeded()) {
			set_error("constraint body %d does not exist", inBody2);
			return -1;
		}
		SixDOFConstraintSettings settings;
		settings.mSpace = EConstraintSpace::WorldSpace;
		settings.mSwingType = ESwingType::Pyramid;
		settings.mPosition1 = RVec3(inPoint1[0], inPoint1[1], inPoint1[2]);
		settings.mPosition2 = RVec3(inPoint2[0], inPoint2[1], inPoint2[2]);
		settings.mAxisX1 = x;
		settings.mAxisY1 = y;
		settings.mAxisX2 = x2;
		settings.mAxisY2 = y2;
		for (int axis = 0; axis < 6; ++axis) {
			const SixDOFConstraintSettings::EAxis eAxis = static_cast<SixDOFConstraintSettings::EAxis>(axis);
			if (inModes[axis] == 0) settings.MakeFixedAxis(eAxis);
			else if (inModes[axis] == 1) settings.MakeFreeAxis(eAxis);
			else settings.SetLimitedAxis(eAxis, inMinLimits[axis], inMaxLimits[axis]);
		}
		if (hasSpring) {
			for (int axis = 0; axis < 3; ++axis) {
				settings.mLimitsSpringSettings[axis] = SpringSettings(ESpringMode::FrequencyAndDamping, inSpringFrequency, inSpringDamping);
			}
		}
		Ref<Constraint> constraint = settings.Create(lock1.GetBody(), lock2.GetBody());
		world->mPhysics.AddConstraint(constraint);
		ConstraintEntry entry;
		entry.mConstraint = constraint;
		entry.mBody1 = id1.GetIndexAndSequenceNumber();
		entry.mBody2 = id2.GetIndexAndSequenceNumber();
		world->mConstraints.push_back(entry);
		return static_cast<int32_t>(world->mConstraints.size());
	}
}

GJ_EXPORT int32_t gj_world_remove_constraint(void *inWorld, int32_t inConstraintId) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return 0;
    if (inConstraintId < 1 || static_cast<size_t>(inConstraintId) > world->mConstraints.size()) return 0;
    ConstraintEntry &entry = world->mConstraints[static_cast<size_t>(inConstraintId - 1)];
    if (entry.mConstraint == nullptr) return 0;
    world->mPhysics.RemoveConstraint(entry.mConstraint);
    entry.mConstraint = nullptr;
    return 1;
}

GJ_EXPORT int32_t gj_world_add_point_constraint(void *inWorld, int32_t inBody1, int32_t inBody2, const float *inPoint1, const float *inPoint2) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return -1;
    if (inPoint1 == nullptr || inPoint2 == nullptr) {
        set_error("constraint world points are required");
        return -1;
    }
    for (int axis = 0; axis < 3; ++axis) {
        if (!std::isfinite(inPoint1[axis]) || !std::isfinite(inPoint2[axis])) {
            set_error("constraint world points must be finite");
            return -1;
        }
    }
    if (inBody1 == inBody2) {
        set_error("point constraint requires two different bodies");
        return -1;
    }
    const BodyLockInterface &lock_interface = world->mPhysics.GetBodyLockInterface();
    BodyID id1(static_cast<uint32>(inBody1));
    BodyID id2(static_cast<uint32>(inBody2));
    {
        BodyLockWrite lock1(lock_interface, id1);
        if (!lock1.Succeeded()) {
            set_error("constraint body %d does not exist", inBody1);
            return -1;
        }
        BodyLockWrite lock2(lock_interface, id2);
        if (!lock2.Succeeded()) {
            set_error("constraint body %d does not exist", inBody2);
            return -1;
        }
        PointConstraintSettings settings;
        settings.mSpace = EConstraintSpace::WorldSpace;
        settings.mPoint1 = RVec3(inPoint1[0], inPoint1[1], inPoint1[2]);
        settings.mPoint2 = RVec3(inPoint2[0], inPoint2[1], inPoint2[2]);
        Ref<Constraint> constraint = settings.Create(lock1.GetBody(), lock2.GetBody());
        world->mPhysics.AddConstraint(constraint);
        ConstraintEntry entry;
        entry.mConstraint = constraint;
        entry.mBody1 = id1.GetIndexAndSequenceNumber();
        entry.mBody2 = id2.GetIndexAndSequenceNumber();
        world->mConstraints.push_back(entry);
        return static_cast<int32_t>(world->mConstraints.size());
    }
}

GJ_EXPORT int32_t gj_world_add_hinge_constraint(void *inWorld, int32_t inBody1, int32_t inBody2, const float *inPoint1, const float *inPoint2, const float *inAxis) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return -1;
    if (inPoint1 == nullptr || inPoint2 == nullptr || inAxis == nullptr) {
        set_error("hinge points and axis are required");
        return -1;
    }
    for (int index = 0; index < 3; ++index) {
        if (!std::isfinite(inPoint1[index]) || !std::isfinite(inPoint2[index]) || !std::isfinite(inAxis[index])) {
            set_error("hinge points and axis must be finite");
            return -1;
        }
    }
    Vec3 axis(inAxis[0], inAxis[1], inAxis[2]);
    const float length_sq = axis.LengthSq();
    if (length_sq < 1e-12f) {
        set_error("hinge axis must be non-zero");
        return -1;
    }
    axis = axis / std::sqrt(length_sq);
    Vec3 helper = std::fabs(axis.GetX()) < 0.9f ? Vec3::sAxisX() : Vec3::sAxisZ();
    Vec3 normal = Vec3(axis.Cross(helper)).Normalized();
    if (inBody1 == inBody2) {
        set_error("hinge constraint requires two different bodies");
        return -1;
    }
    const BodyLockInterface &lock_interface = world->mPhysics.GetBodyLockInterface();
    BodyID id1(static_cast<uint32>(inBody1));
    BodyID id2(static_cast<uint32>(inBody2));
    {
        BodyLockWrite lock1(lock_interface, id1);
        if (!lock1.Succeeded()) {
            set_error("constraint body %d does not exist", inBody1);
            return -1;
        }
        BodyLockWrite lock2(lock_interface, id2);
        if (!lock2.Succeeded()) {
            set_error("constraint body %d does not exist", inBody2);
            return -1;
        }
        HingeConstraintSettings settings;
        settings.mSpace = EConstraintSpace::WorldSpace;
        settings.mPoint1 = RVec3(inPoint1[0], inPoint1[1], inPoint1[2]);
        settings.mPoint2 = RVec3(inPoint2[0], inPoint2[1], inPoint2[2]);
        settings.mHingeAxis1 = axis;
        settings.mHingeAxis2 = axis;
        settings.mNormalAxis1 = normal;
        settings.mNormalAxis2 = normal;
        Ref<Constraint> constraint = settings.Create(lock1.GetBody(), lock2.GetBody());
        world->mPhysics.AddConstraint(constraint);
        ConstraintEntry entry;
        entry.mConstraint = constraint;
        entry.mBody1 = id1.GetIndexAndSequenceNumber();
        entry.mBody2 = id2.GetIndexAndSequenceNumber();
        world->mConstraints.push_back(entry);
        return static_cast<int32_t>(world->mConstraints.size());
    }
}

GJ_EXPORT int32_t gj_world_add_slider_constraint(void *inWorld, int32_t inBody1, int32_t inBody2, const float *inPoint1, const float *inPoint2, const float *inAxis) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return -1;
    if (inPoint1 == nullptr || inPoint2 == nullptr || inAxis == nullptr) {
        set_error("slider points and axis are required");
        return -1;
    }
    for (int index = 0; index < 3; ++index) {
        if (!std::isfinite(inPoint1[index]) || !std::isfinite(inPoint2[index]) || !std::isfinite(inAxis[index])) {
            set_error("slider points and axis must be finite");
            return -1;
        }
    }
    Vec3 axis(inAxis[0], inAxis[1], inAxis[2]);
    const float length_sq = axis.LengthSq();
    if (length_sq < 1e-12f) {
        set_error("slider axis must be non-zero");
        return -1;
    }
    axis = axis / std::sqrt(length_sq);
    Vec3 helper = std::fabs(axis.GetX()) < 0.9f ? Vec3::sAxisX() : Vec3::sAxisZ();
    Vec3 normal = Vec3(axis.Cross(helper)).Normalized();
    if (inBody1 == inBody2) {
        set_error("slider constraint requires two different bodies");
        return -1;
    }
    const BodyLockInterface &lock_interface = world->mPhysics.GetBodyLockInterface();
    BodyID id1(static_cast<uint32>(inBody1));
    BodyID id2(static_cast<uint32>(inBody2));
    {
        BodyLockWrite lock1(lock_interface, id1);
        if (!lock1.Succeeded()) {
            set_error("constraint body %d does not exist", inBody1);
            return -1;
        }
        BodyLockWrite lock2(lock_interface, id2);
        if (!lock2.Succeeded()) {
            set_error("constraint body %d does not exist", inBody2);
            return -1;
        }
        SliderConstraintSettings settings;
        settings.mSpace = EConstraintSpace::WorldSpace;
        settings.mAutoDetectPoint = false;
        settings.mPoint1 = RVec3(inPoint1[0], inPoint1[1], inPoint1[2]);
        settings.mPoint2 = RVec3(inPoint2[0], inPoint2[1], inPoint2[2]);
        settings.mSliderAxis1 = axis;
        settings.mSliderAxis2 = axis;
        settings.mNormalAxis1 = normal;
        settings.mNormalAxis2 = normal;
        Ref<Constraint> constraint = settings.Create(lock1.GetBody(), lock2.GetBody());
        world->mPhysics.AddConstraint(constraint);
        ConstraintEntry entry;
        entry.mConstraint = constraint;
        entry.mBody1 = id1.GetIndexAndSequenceNumber();
        entry.mBody2 = id2.GetIndexAndSequenceNumber();
        world->mConstraints.push_back(entry);
        return static_cast<int32_t>(world->mConstraints.size());
    }
}

GJ_EXPORT int32_t gj_world_add_hinge_constraint_limited(void *inWorld, int32_t inBody1, int32_t inBody2, const float *inPoint1, const float *inPoint2, const float *inAxis, float inMinAngle, float inMaxAngle) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return -1;
    if (inPoint1 == nullptr || inPoint2 == nullptr || inAxis == nullptr) {
        set_error("hinge points and axis are required");
        return -1;
    }
    if (!std::isfinite(inMinAngle) || !std::isfinite(inMaxAngle) || inMinAngle < -JPH_PI - 1.0e-4f || inMaxAngle > JPH_PI + 1.0e-4f || inMinAngle > 0.0f || inMaxAngle < 0.0f || inMinAngle > inMaxAngle) {
        set_error("hinge limits must satisfy -pi <= min <= 0 <= max <= pi");
        return -1;
    }
    for (int index = 0; index < 3; ++index) {
        if (!std::isfinite(inPoint1[index]) || !std::isfinite(inPoint2[index]) || !std::isfinite(inAxis[index])) {
            set_error("hinge points and axis must be finite");
            return -1;
        }
    }
    Vec3 axis(inAxis[0], inAxis[1], inAxis[2]);
    const float length_sq = axis.LengthSq();
    if (length_sq < 1e-12f) {
        set_error("hinge axis must be non-zero");
        return -1;
    }
    axis = axis / std::sqrt(length_sq);
    Vec3 helper = std::fabs(axis.GetX()) < 0.9f ? Vec3::sAxisX() : Vec3::sAxisZ();
    Vec3 normal = Vec3(axis.Cross(helper)).Normalized();
    if (inBody1 == inBody2) {
        set_error("hinge constraint requires two different bodies");
        return -1;
    }
    const BodyLockInterface &lock_interface = world->mPhysics.GetBodyLockInterface();
    BodyID id1(static_cast<uint32>(inBody1));
    BodyID id2(static_cast<uint32>(inBody2));
    {
        BodyLockWrite lock1(lock_interface, id1);
        if (!lock1.Succeeded()) {
            set_error("constraint body %d does not exist", inBody1);
            return -1;
        }
        BodyLockWrite lock2(lock_interface, id2);
        if (!lock2.Succeeded()) {
            set_error("constraint body %d does not exist", inBody2);
            return -1;
        }
        HingeConstraintSettings settings;
        settings.mSpace = EConstraintSpace::WorldSpace;
        settings.mPoint1 = RVec3(inPoint1[0], inPoint1[1], inPoint1[2]);
        settings.mPoint2 = RVec3(inPoint2[0], inPoint2[1], inPoint2[2]);
        settings.mHingeAxis1 = axis;
        settings.mHingeAxis2 = axis;
        settings.mNormalAxis1 = normal;
        settings.mNormalAxis2 = normal;
        settings.mLimitsMin = inMinAngle;
        settings.mLimitsMax = inMaxAngle;
        Ref<Constraint> constraint = settings.Create(lock1.GetBody(), lock2.GetBody());
        world->mPhysics.AddConstraint(constraint);
        ConstraintEntry entry;
        entry.mConstraint = constraint;
        entry.mBody1 = id1.GetIndexAndSequenceNumber();
        entry.mBody2 = id2.GetIndexAndSequenceNumber();
        world->mConstraints.push_back(entry);
        return static_cast<int32_t>(world->mConstraints.size());
    }
}

GJ_EXPORT int32_t gj_world_add_slider_constraint_limited(void *inWorld, int32_t inBody1, int32_t inBody2, const float *inPoint1, const float *inPoint2, const float *inAxis, float inMinLimit, float inMaxLimit) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return -1;
    if (inPoint1 == nullptr || inPoint2 == nullptr || inAxis == nullptr) {
        set_error("slider points and axis are required");
        return -1;
    }
    if (!std::isfinite(inMinLimit) || !std::isfinite(inMaxLimit) || inMinLimit > 0.0f || inMaxLimit < 0.0f || inMinLimit > inMaxLimit) {
        set_error("slider limits must satisfy min <= 0 <= max");
        return -1;
    }
    for (int index = 0; index < 3; ++index) {
        if (!std::isfinite(inPoint1[index]) || !std::isfinite(inPoint2[index]) || !std::isfinite(inAxis[index])) {
            set_error("slider points and axis must be finite");
            return -1;
        }
    }
    Vec3 axis(inAxis[0], inAxis[1], inAxis[2]);
    const float length_sq = axis.LengthSq();
    if (length_sq < 1e-12f) {
        set_error("slider axis must be non-zero");
        return -1;
    }
    axis = axis / std::sqrt(length_sq);
    Vec3 helper = std::fabs(axis.GetX()) < 0.9f ? Vec3::sAxisX() : Vec3::sAxisZ();
    Vec3 normal = Vec3(axis.Cross(helper)).Normalized();
    if (inBody1 == inBody2) {
        set_error("slider constraint requires two different bodies");
        return -1;
    }
    const BodyLockInterface &lock_interface = world->mPhysics.GetBodyLockInterface();
    BodyID id1(static_cast<uint32>(inBody1));
    BodyID id2(static_cast<uint32>(inBody2));
    {
        BodyLockWrite lock1(lock_interface, id1);
        if (!lock1.Succeeded()) {
            set_error("constraint body %d does not exist", inBody1);
            return -1;
        }
        BodyLockWrite lock2(lock_interface, id2);
        if (!lock2.Succeeded()) {
            set_error("constraint body %d does not exist", inBody2);
            return -1;
        }
        SliderConstraintSettings settings;
        settings.mSpace = EConstraintSpace::WorldSpace;
        settings.mAutoDetectPoint = false;
        settings.mPoint1 = RVec3(inPoint1[0], inPoint1[1], inPoint1[2]);
        settings.mPoint2 = RVec3(inPoint2[0], inPoint2[1], inPoint2[2]);
        settings.mSliderAxis1 = axis;
        settings.mSliderAxis2 = axis;
        settings.mNormalAxis1 = normal;
        settings.mNormalAxis2 = normal;
        settings.mLimitsMin = inMinLimit;
        settings.mLimitsMax = inMaxLimit;
        Ref<Constraint> constraint = settings.Create(lock1.GetBody(), lock2.GetBody());
        world->mPhysics.AddConstraint(constraint);
        ConstraintEntry entry;
        entry.mConstraint = constraint;
        entry.mBody1 = id1.GetIndexAndSequenceNumber();
        entry.mBody2 = id2.GetIndexAndSequenceNumber();
        world->mConstraints.push_back(entry);
        return static_cast<int32_t>(world->mConstraints.size());
    }
}

GJ_EXPORT uint32_t gj_world_constraint_count(void *inWorld) {
    World *world = static_cast<World *>(inWorld);
    if (!valid_world(world)) return 0;
    uint32_t count = 0;
    for (const ConstraintEntry &entry : world->mConstraints) {
        if (entry.mConstraint != nullptr) ++count;
    }
    return count;
}

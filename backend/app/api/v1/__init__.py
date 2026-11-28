from fastapi import APIRouter

from app.api.v1 import auth, devices, users

router = APIRouter()
router.include_router(auth.router)
router.include_router(devices.router)
router.include_router(users.router)

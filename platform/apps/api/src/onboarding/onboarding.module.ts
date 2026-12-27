import { Module } from "@nestjs/common";
import { InstallationPublishController, OnboardingController } from "./onboarding.controller";
import { OnboardingService } from "./onboarding.service";
@Module({ controllers: [OnboardingController, InstallationPublishController], providers: [OnboardingService] })
export class OnboardingModule {}

import { Module } from '@nestjs/common';

/**
 * SearchModule — placeholder module reserved for the unified global search
 * surface (employees / leave / attendance / documents). Nothing inside the
 * app references a search controller yet, so the module ships empty and any
 * future search services can register here without touching app.module.
 */
@Module({
  providers: [],
  exports: [],
})
export class SearchModule {}

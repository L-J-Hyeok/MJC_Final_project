<template>
  <fieldset class="device-picker">
    <legend>관련 기기 (선택)</legend>
    <div class="picker-sources" role="group" aria-label="기기 선택 방식">
      <button
        type="button"
        :aria-pressed="source === 'owned'"
        @click="
          source = 'owned';
          loadOwned();
        "
      >
        내 보유 기기</button
      ><button
        type="button"
        :aria-pressed="source === 'catalog'"
        @click="
          source = 'catalog';
          loadCatalog();
        "
      >
        전체 기기 검색
      </button>
    </div>
    <template v-if="source === 'owned'">
      <p v-if="ownedError" role="alert">{{ ownedError }}</p>
      <label
        >등록한 기기<select
          :value="modelValue?.owned_device_id || ''"
          @change="selectOwned($event.target.value)"
        >
          <option value="">선택하지 않음</option>
          <option
            v-for="d in ownedRows"
            :key="d.id"
            :value="String(d.id)"
            :disabled="!canUseOwned(d)"
          >
            {{ ownedName(d)
            }}{{ canUseOwned(d) ? "" : " (공개 제품 연결 없음)" }}
          </option>
        </select></label
      >
      <p v-if="!ownedLoading && !ownedRows.length">
        마이페이지에 등록한 기기가 없습니다.
        <router-link to="/profile#my-devices">보유 기기 등록</router-link>
      </p>
      <small
        >공개 제품에 연결된 보유 기기를 선택할 수 있습니다. 구매 정보는 글에
        표시되지 않습니다.</small
      >
    </template>
    <template v-else>
      <label
        >제품군<select v-model="category">
          <option
            v-for="c in CATEGORY_DEFINITIONS"
            :key="c.slug"
            :value="c.slug"
          >
            {{ c.name }}
          </option>
        </select></label
      >

      <label
        >제품 검색<input
          v-model="search"
          type="search"
          maxlength="100"
          placeholder="제품명 검색"
      /></label>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="loading" role="status">기기를 불러오는 중입니다.</p>
      <label
        >연결 기기<select
          :value="selected"
          @change="choose($event.target.value)"
        >
          <option value="">연결하지 않음</option>
          <option v-for="p in matches" :key="p.slug" :value="p.slug">
            {{ p.name }}
          </option>
        </select></label
      >
    </template>
    <p v-if="modelValue">
      선택한 기기: {{ selectedName }}
      <small v-if="selected || modelValue?.owned_device_id"
        >본문에서 #{{ selectedName.replace(/\s+/g, "") }} 태그로 기기를 연결할
        수 있습니다.</small
      >
      <button type="button" @click="emit('update:modelValue', null)">
        연결 해제
      </button>
    </p>
  </fieldset>
</template>
<script setup>
import { ref, computed, onMounted } from "vue";
import { request } from "../api/client";
import {
  fetchUnifiedCatalog,
  CATEGORY_DEFINITIONS,
} from "../api/unifiedCatalog";
const props = defineProps({ modelValue: { type: Object, default: null } }),
  emit = defineEmits(["update:modelValue"]);
const source = ref(props.modelValue?.category ? "catalog" : "owned"),
  ownedRows = ref([]),
  ownedLoading = ref(false),
  ownedError = ref("");
const ownedName = (d) =>
  d.product?.model_name || d.manual_model_name || "등록 기기";
const canUseOwned = (d) =>
  d.source === "catalog" &&
  d.product &&
  (d.variant_id || d.catalog_model_id) &&
  CATEGORY_DEFINITIONS.some((c) => c.slug === d.category);
async function loadOwned() {
  if (ownedLoading.value) return;
  ownedLoading.value = true;
  ownedError.value = "";
  try {
    const all = [];
    let cursor = null;
    do {
      const q = new URLSearchParams({ limit: "20" });
      if (cursor) q.set("cursor", cursor);
      const r = await request("/api/owned-devices?" + q);
      all.push(...r.data);
      if (!r.next_cursor || r.next_cursor === cursor) break;
      cursor = r.next_cursor;
    } while (cursor);
    ownedRows.value = all;
  } catch {
    ownedError.value =
      "보유 기기를 불러오지 못했습니다. 로그인 상태를 확인해 주세요.";
  } finally {
    ownedLoading.value = false;
  }
}
function selectOwned(id) {
  const row = ownedRows.value.find((d) => String(d.id) === id);
  if (row && !canUseOwned(row)) return;
  emit("update:modelValue", row ? { owned_device_id: String(row.id) } : null);
}
const category = ref(props.modelValue?.category || "smartphone"),
  search = ref(""),
  products = ref([]),
  loading = ref(false),
  error = ref("");
const matches = computed(() =>
  products.value.filter(
    (p) =>
      p.category?.slug === category.value &&
      p.name.toLowerCase().includes(search.value.toLowerCase())
  )
);
const same = (p) =>
  props.modelValue &&
  p.category?.slug === props.modelValue.category &&
  (props.modelValue.category === "smartphone"
    ? String(p.defaultVariantId) === props.modelValue.variant_id
    : String(p.modelId) === props.modelValue.model_id);
const selected = computed(() => products.value.find(same)?.slug || "");
const selectedName = computed(() =>
  props.modelValue?.owned_device_id
    ? ownedName(
        ownedRows.value.find(
          (d) => String(d.id) === props.modelValue.owned_device_id
        ) || {}
      )
    : products.value.find(same)?.name || "연결된 기기"
);
function choose(slug) {
  const p = matches.value.find((p) => p.slug === slug);
  emit(
    "update:modelValue",
    p
      ? p.category.slug === "smartphone"
        ? { category: "smartphone", variant_id: String(p.defaultVariantId) }
        : { category: p.category.slug, model_id: String(p.modelId) }
      : null
  );
}
let catalogLoaded = false;
async function loadCatalog() {
  if (catalogLoaded || loading.value) return;
  loading.value = true;
  error.value = "";
  try {
    products.value = (await fetchUnifiedCatalog()).products || [];
    catalogLoaded = true;
  } catch {
    error.value =
      "기기를 불러오지 못했습니다. 전체 기기 검색을 다시 눌러 주세요.";
  } finally {
    loading.value = false;
  }
}
onMounted(() => (source.value === "owned" ? loadOwned() : loadCatalog()));
</script>
<style scoped>
.device-picker {
  border: 1px solid var(--line2);
  padding: 12px;
  border-radius: 10px;
}
.device-picker label {
  display: grid;
  gap: 6px;
  margin: 10px 0;
}
.device-picker input,
.device-picker select {
  width: 100%;
  max-width: 100%;
  padding: 10px;
  border: 1px solid var(--line2);
  background: var(--card);
  color: var(--text);
  border-radius: 8px;
}
.picker-sources {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 6px 0 12px;
}
.picker-sources button {
  border: 1px solid var(--line2);
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  font-size: 13px;
  padding: 7px 10px;
}
.picker-sources button[aria-pressed="true"] {
  background: color-mix(in srgb, var(--acc) 12%, transparent);
  color: var(--acc);
}
.device-picker small {
  display: block;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.6;
  margin-top: 8px;
}
</style>

<template>
  <!-- aside : 화면 왼쪽에 고정된 사이드바 영역입니다. HTML 주석은 이렇게 작성합니다. -->
  <aside class="side-menu" aria-label="주요 메뉴">

    <!-- ── 맨 위 "편집" 버튼 ── -->
    <!-- 누를 때마다 편집 모드(isEditMode)를 켜고 끕니다. 켜져 있는 동안에만 아래 메뉴 줄마다 ✏️ 수정 / 📁 폴더 버튼이 나타납니다. -->
    <!-- v-if="isAdmin" : 게시판 관리는 관리자만 할 수 있으므로, 멤버에게는 이 버튼을 만들지 않습니다. -->
    <!-- :class="{ active: isEditMode }" : 편집 모드가 켜져 있으면 active 클래스를 붙여서 파란색으로 강조합니다. -->
    <!-- {{ isEditMode ? '완료' : '편집' }} : 삼항연산자(조건 ? A : B)입니다. 편집 모드면 '완료', 아니면 '편집' 글자를 보여줍니다. -->
    <button
      v-if="isAdmin"
      class="side-menu-edit-toggle"
      :class="{ active: isEditMode }"
      :title="isEditMode ? '편집 끝내기' : '게시판 이름 변경 / 삭제 / 하위 메뉴 추가'"
      @click="toggleEditMode"
    >{{ isEditMode ? '완료' : '편집' }}</button>

    <!-- boardTree 배열을 반복합니다. 각 board 는 부모 메뉴이며 children 배열에 하위 메뉴가 있습니다. -->
    <!-- v-for : 배열을 순서대로 반복해서 같은 모양의 HTML을 여러 개 만듭니다. -->
    <!-- 이 div 하나가 "부모 메뉴 1줄 + 그 하위 메뉴들" 묶음(board-group)입니다. -->
    <!-- 편집 모드에서 다른 메뉴를 끌어다 이 묶음 위에 놓으면, 이 묶음의 부모 메뉴 밑으로 들어갑니다. (놓을 곳 역할) -->
    <!--   :class="{ 'drop-target': ... }" : 끌고 있는 메뉴가 이 묶음 위에 올라와 있으면 drop-target 클래스를 붙여 파란 테두리로 표시합니다. -->
    <!--   @dragover  : 끌고 있는 것이 이 묶음 위에 있는 동안 계속 실행됩니다. 놓을 수 있는 곳인지 판단합니다. -->
    <!--   @dragleave : 끌고 있는 것이 이 묶음 밖으로 나가면 실행됩니다. -->
    <!--   @drop      : 이 묶음 위에서 마우스를 떼면 실행됩니다. 실제로 메뉴를 옮깁니다. -->
    <!--   $event     : 브라우저가 넘겨주는 이벤트 정보 객체입니다. 함수에 다른 값(board.key)도 같이 넘길 때 이렇게 적습니다. -->
    <div
      v-for="board in boardTree"
      :key="board.key"
      class="board-group"
      :class="{ 'drop-target': dropTargetKey === board.key }"
      @dragover="onDragOver($event, board.key)"
      @dragleave="onDragLeave($event, board.key)"
      @drop="onDrop($event, board.key)"
    >

      <!-- ── 부모 메뉴 항목 ── -->
      <!-- :class="{ 'item-active': ... }" : 현재 선택된 게시판이면 item-active 클래스를 추가합니다. -->
      <!-- item-active 가 있으면 래퍼 전체(버튼 영역 포함)에 파란 배경이 적용됩니다. -->
      <!-- :draggable="canDrag(board)" : true 이면 이 줄을 마우스로 집어서 끌 수 있습니다. (편집 모드 + 직접 추가한 메뉴 + 하위 메뉴 없음) -->
      <!--   is-draggable : 집을 수 있는 줄에 붙는 클래스입니다. 마우스가 손 모양이 됩니다. -->
      <!--   is-dragging  : 지금 끌고 있는 원래 줄에 붙는 클래스입니다. 흐리게 보입니다. -->
      <!--   draggingBoard?.key : ?. 는 앞의 값이 null 이면 오류 없이 넘어가는 문법입니다. (코틀린의 ?. 와 같습니다) -->
      <!-- @dragstart : 줄을 집어서 끌기 시작하는 순간 실행됩니다. @dragend : 끌기가 끝나면(취소 포함) 실행됩니다. -->
      <div
        class="board-item-wrap"
        :class="{
          'item-active': currentBoard === board.key,
          'is-draggable': canDrag(board),
          'is-dragging': draggingBoard?.key === board.key,
        }"
        :draggable="canDrag(board)"
        @dragstart="onDragStart($event, board)"
        @dragend="onDragEnd"
      >

        <!-- 편집 모드일 때: editingKey가 이 게시판의 key와 같으면 입력 폼을 보여줍니다. -->
        <template v-if="editingKey === board.key">
          <div class="edit-board-form">
            <!-- ref="editInputEl" : 이 input 요소를 직접 제어할 때 씁니다. (포커스 이동용) -->
            <input
              ref="editInputEl"
              v-model="editName"
              class="add-board-input"
              placeholder="게시판 이름"
              maxlength="20"
              @keyup.enter="confirmRename(board.key)"
              @keyup.esc="cancelEdit"
            />
            <div class="edit-board-actions">
              <button class="add-board-confirm" @click="confirmRename(board.key)">변경</button>
              <button class="board-delete-btn" @click="confirmDelete(board.key, board.label)">삭제</button>
              <button class="add-board-cancel" @click="cancelEdit">취소</button>
            </div>
          </div>
        </template>

        <!-- 일반 모드일 때: 메뉴 링크 + 편집 버튼(조건부) + 폴더 버튼 -->
        <template v-else>
          <!-- RouterLink : 클릭 시 페이지를 이동하는 링크입니다. -->
          <RouterLink
            class="side-menu-item"
            :class="{ active: currentBoard === board.key }"
            :to="board.key === 'project' ? '/' : `/?board=${board.key}`"
          >{{ board.label }}</RouterLink>

          <!-- 편집 버튼: 사용자가 추가한 게시판(key가 'board_'로 시작)에만 표시합니다. -->
          <!-- isAdmin && : 게시판 관리는 관리자만 할 수 있으므로, 멤버에게는 이 버튼을 숨깁니다. (&& = 그리고) -->
          <!-- isEditMode && : 맨 위 "편집" 버튼을 눌러 편집 모드를 켰을 때만 이 버튼을 만듭니다. -->
          <!--   v-if 가 false 이면 버튼이 아예 만들어지지 않아 자리도 차지하지 않습니다. (안드로이드의 View.GONE 과 비슷) -->
          <button
            v-if="isAdmin && isEditMode && isCustomBoard(board.key)"
            class="board-edit-btn"
            title="게시판 이름 변경 / 삭제"
            @click="startEdit(board)"
          >✏️</button>

          <!-- 폴더 버튼: 편집 모드일 때 모든 메뉴에 표시됩니다. 클릭하면 하위 메뉴 추가 입력 폼이 열립니다. -->
          <!-- addingSubOf === board.key 이면 같은 버튼을 다시 누른 것이므로 폼을 닫습니다. (토글) -->
          <!-- v-if="isAdmin && isEditMode" : 하위 메뉴 추가도 관리자만 할 수 있고, 편집 모드를 켰을 때만 버튼을 만듭니다. -->
          <button
            v-if="isAdmin && isEditMode"
            class="board-subfolder-btn"
            :class="{ active: addingSubOf === board.key }"
            title="하위 메뉴 추가"
            @click="startAddSub(board.key)"
          >📁</button>
        </template>
      </div>

      <!-- ── 하위 메뉴 항목들 ── -->
      <!-- board.children : 이 부모 메뉴에 속한 하위 메뉴 배열입니다. -->
      <!-- 하위 메뉴 줄도 부모 메뉴 줄과 똑같이 편집 모드에서 마우스로 집을 수 있습니다. (:draggable, @dragstart, @dragend) -->
      <!--   집어서 맨 아래 "최상위 메뉴로 꺼내기" 칸에 놓으면 밖으로 나가고, 다른 메뉴 위에 놓으면 그 메뉴 밑으로 옮겨집니다. -->
      <div
        v-for="child in board.children"
        :key="child.key"
        class="board-item-wrap sub-item"
        :class="{
          'item-active': currentBoard === child.key,
          'is-draggable': canDrag(child),
          'is-dragging': draggingBoard?.key === child.key,
        }"
        :draggable="canDrag(child)"
        @dragstart="onDragStart($event, child)"
        @dragend="onDragEnd"
      >
        <!-- 하위 메뉴 편집 모드 -->
        <template v-if="editingKey === child.key">
          <div class="edit-board-form">
            <input
              ref="editInputEl"
              v-model="editName"
              class="add-board-input"
              placeholder="게시판 이름"
              maxlength="20"
              @keyup.enter="confirmRename(child.key)"
              @keyup.esc="cancelEdit"
            />
            <div class="edit-board-actions">
              <button class="add-board-confirm" @click="confirmRename(child.key)">변경</button>
              <button class="board-delete-btn" @click="confirmDelete(child.key, child.label)">삭제</button>
              <button class="add-board-cancel" @click="cancelEdit">취소</button>
            </div>
          </div>
        </template>

        <!-- 하위 메뉴 일반 모드 -->
        <template v-else>
          <RouterLink
            class="side-menu-item side-menu-sub-item"
            :class="{ active: currentBoard === child.key }"
            :to="`/?board=${child.key}`"
          >{{ child.label }}</RouterLink>

          <!-- 하위 메뉴도 사용자 추가 항목이면 편집 버튼을 표시합니다. (관리자만, 편집 모드를 켰을 때만) -->
          <button
            v-if="isAdmin && isEditMode && isCustomBoard(child.key)"
            class="board-edit-btn"
            title="게시판 이름 변경 / 삭제"
            @click="startEdit(child)"
          >✏️</button>

          <!-- ↩ 꺼내기 버튼: 이 하위 메뉴를 다시 최상위 메뉴로 꺼냅니다. (관리자만, 편집 모드를 켰을 때만) -->
          <!-- changeParent(child.key, null) : 두 번째 값 null 은 "부모 없음 = 최상위 메뉴"라는 뜻입니다. -->
          <!-- 끌어다 놓기로 잘못 넣었을 때 되돌릴 수 있도록 만든 버튼입니다. 꺼내면 원래 있던 순서 자리로 돌아갑니다. -->
          <button
            v-if="isAdmin && isEditMode && isCustomBoard(child.key)"
            class="board-edit-btn"
            title="최상위 메뉴로 꺼내기"
            @click="changeParent(child.key, null)"
          >↩</button>
        </template>
      </div>

      <!-- ── 놓을 곳 미리보기 ── -->
      <!-- 끌고 있는 메뉴가 이 묶음 위에 올라와 있는 동안에만, 하위 메뉴 자리에 점선 상자로 "여기로 들어갑니다"를 보여줍니다. -->
      <!-- 마우스를 떼면 이 상자는 사라지고 실제 하위 메뉴가 그려집니다. -->
      <!-- span : 글자를 감싸는 태그입니다. 미리보기는 눌러서 이동하는 링크가 아니므로 RouterLink 대신 span 을 썼습니다. -->
      <div v-if="dropTargetKey === board.key" class="board-item-wrap sub-item drop-preview">
        <span class="side-menu-item side-menu-sub-item">{{ draggingBoard?.label }}</span>
      </div>

      <!-- ── 하위 메뉴 추가 입력 폼 ── -->
      <!-- addingSubOf === board.key 일 때만 이 부모 메뉴 아래에 입력 폼이 나타납니다. -->
      <div v-if="addingSubOf === board.key" class="add-board-form add-submenu-form">
        <!-- ref="subInputEl" : v-for 안에 있어서 배열로 수집됩니다. [0]으로 첫 번째 요소에 접근합니다. -->
        <input
          ref="subInputEl"
          v-model="newSubName"
          class="add-board-input"
          placeholder="하위 메뉴 이름"
          maxlength="20"
          @keyup.enter="confirmAddSub"
          @keyup.esc="cancelAddSub"
        />
        <div class="add-board-actions">
          <button class="add-board-confirm" @click="confirmAddSub">확인</button>
          <button class="add-board-cancel" @click="cancelAddSub">취소</button>
        </div>
      </div>

    </div>

    <!-- 게시판 추가 입력 폼: isAdding이 true일 때만 표시됩니다. -->
    <div v-if="isAdding" class="add-board-form">
      <input
        ref="inputEl"
        v-model="newBoardName"
        class="add-board-input"
        placeholder="게시판 이름"
        maxlength="20"
        @keyup.enter="confirmAdd"
        @keyup.esc="cancelAdd"
      />
      <div class="add-board-actions">
        <button class="add-board-confirm" @click="confirmAdd">확인</button>
        <button class="add-board-cancel" @click="cancelAdd">취소</button>
      </div>
    </div>

    <!-- 게시판 추가하기 버튼: isAdding이 false이고 관리자일 때만 표시됩니다. -->
    <!-- v-else-if : 위의 v-if(isAdding)가 false일 때, 이 조건(isAdmin)도 맞아야 보여줍니다. 멤버에게는 보이지 않습니다. -->
    <button v-else-if="isAdmin" class="side-menu-add-btn" @click="startAdd">
      + 게시판 추가하기
    </button>

    <!-- ── "최상위 메뉴로 꺼내기" 놓을 곳 ── -->
    <!-- 하위 메뉴를 끌고 있는 동안에만 나타나는 점선 상자입니다. 여기에 놓으면 그 메뉴가 최상위 메뉴로 나갑니다. -->
    <!-- v-if="draggingBoard?.parent_key" : 끌고 있는 메뉴에 부모(parent_key)가 있을 때만 만듭니다. -->
    <!--   끌고 있는 것이 없거나(null) 최상위 메뉴를 끌고 있으면 값이 비어 있어서 만들어지지 않습니다. -->
    <!-- TOP_LEVEL : "이 꺼내기 칸"을 가리키는 고정 값입니다. 메뉴 묶음은 board.key 를 넘기고, 이 칸은 TOP_LEVEL 을 넘깁니다. -->
    <!-- 메뉴 묶음과 같은 함수(onDragOver / onDragLeave / onDrop)를 그대로 씁니다. -->
    <!-- 맨 끝에 둔 이유 : 끄는 도중에 새로 생기는 요소라서, 위쪽에 넣으면 그 아래 메뉴들이 전부 밀려 내려갑니다. -->
    <div
      v-if="draggingBoard?.parent_key"
      class="top-level-drop-zone"
      :class="{ 'drop-target': dropTargetKey === TOP_LEVEL }"
      @dragover="onDragOver($event, TOP_LEVEL)"
      @dragleave="onDragLeave($event, TOP_LEVEL)"
      @drop="onDrop($event, TOP_LEVEL)"
    >⬆ 최상위 메뉴로 꺼내기</div>
  </aside>
</template>

<script setup>
// computed : 다른 값이 바뀔 때 자동으로 재계산되는 읽기전용 값입니다.
// nextTick : Vue가 화면을 다시 그린 직후에 코드를 실행할 때 사용합니다.
// ref : 반응형 변수를 만들 때 사용합니다.
// onMounted : 컴포넌트가 화면에 처음 표시될 때 실행할 코드를 등록합니다.
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useBoards } from '../composables/useBoards.js'
// useAuth : 로그인 상태 ViewModel 입니다. isAdmin 으로 게시판 관리 버튼(추가/편집/하위메뉴)을 관리자에게만 보여줍니다.
import { useAuth } from '../composables/useAuth.js'

const { isAdmin } = useAuth()

const route  = useRoute()
const router = useRouter()

const { boards, boardMap, addBoard, renameBoard, moveBoard, deleteBoard, loadBoards } = useBoards()

onMounted(loadBoards)

// currentBoard : 현재 URL의 ?board= 값을 읽어서 어떤 메뉴가 활성화(파란색)될지 판단합니다.
const currentBoard = computed(() => route.query.board || 'project')

// boardTree : boards 배열을 부모-자식 트리 구조로 변환합니다.
// parent_key 가 없는 항목이 최상위 메뉴, parent_key 가 있는 항목이 하위 메뉴입니다.
// 결과 예시:
//   [
//     { key: 'project', label: '프로젝트', children: [] },
//     { key: 'board_1', label: '앱팀', children: [
//       { key: 'board_2', label: 'iOS', parent_key: 'board_1' }
//     ]}
//   ]
const boardTree = computed(() => {
  // filter() : 조건에 맞는 항목만 남긴 새 배열을 만듭니다.
  // !b.parent_key : parent_key 가 null, undefined, '' 이면 true → 최상위 메뉴입니다.
  const topLevel = boards.value.filter(b => !b.parent_key)

  // map() : 배열의 각 항목을 변환해서 새 배열을 만듭니다.
  // 각 최상위 메뉴에 children 배열을 추가합니다.
  return topLevel.map(b => ({
    ...b,
    // c.parent_key === b.key : 이 부모의 key 와 같은 parent_key 를 가진 항목이 하위 메뉴입니다.
    children: boards.value.filter(c => c.parent_key === b.key),
  }))
})

// isCustomBoard : 사용자가 추가한 게시판인지 확인하는 함수입니다.
// key가 'board_'로 시작하면 사용자 추가 게시판입니다.
function isCustomBoard(key) {
  return key.startsWith('board_')
}

// ── 편집 모드 UI 상태 ─────────────────────────────────────

// isEditMode : 편집 모드인지 여부입니다. true 일 때만 메뉴 줄마다 ✏️ 수정 / 📁 폴더 버튼을 화면에 만듭니다.
// ref(false) : 처음에는 꺼진 상태(false)로 시작합니다. 값이 바뀌면 화면이 자동으로 다시 그려집니다. (안드로이드의 LiveData 와 비슷)
// 예전에는 메뉴 줄에 마우스를 올리면 버튼이 나타났는데, 맨 위 "편집" 버튼을 눌렀을 때만 나타나도록 바꿨습니다.
const isEditMode = ref(false)

// toggleEditMode : 맨 위 "편집" 버튼을 누르면 실행됩니다. 지금 상태의 반대로 바꿉니다. (! = true↔false 뒤집기)
function toggleEditMode() {
  isEditMode.value = !isEditMode.value
  // if : 조건이 맞을 때만 { } 안의 코드를 실행합니다. 여기서는 편집 모드를 "끈" 경우입니다.
  // 편집 모드를 끄면 ✏️ / 📁 버튼이 사라지므로, 그 버튼으로 열었던 이름 변경 폼과 하위 메뉴 추가 폼도 함께 닫습니다.
  if (!isEditMode.value) {
    cancelEdit()
    cancelAddSub()
  }
}

// ── 최상위 게시판 추가 UI 상태 ────────────────────────────

const isAdding     = ref(false)
const newBoardName = ref('')
const inputEl      = ref(null)

async function startAdd() {
  cancelEdit()
  cancelAddSub()
  isAdding.value     = true
  newBoardName.value = ''
  await nextTick()
  inputEl.value?.focus()
}

function cancelAdd() {
  isAdding.value     = false
  newBoardName.value = ''
}

async function confirmAdd() {
  const name = newBoardName.value.trim()
  if (!name) return
  try {
    // parentKey 없이 호출하면 최상위 메뉴로 추가됩니다.
    const result = await addBoard(name)
    if (result.ok) {
      cancelAdd()
    } else {
      alert(result.error)
    }
  } catch {
    alert('서버에 연결할 수 없습니다. 서버가 실행 중인지 확인해주세요.')
  }
}

// ── 하위 메뉴 추가 UI 상태 ────────────────────────────────

// addingSubOf : 폴더(📁) 버튼을 클릭한 부모 메뉴의 key입니다. null이면 폼이 닫혀 있습니다.
const addingSubOf = ref(null)
// newSubName : 하위 메뉴 이름 입력 변수입니다.
const newSubName  = ref('')
// subInputEl : 하위 메뉴 이름 입력창 참조입니다.
// v-for 안에 있어서 Vue 3는 배열로 수집합니다. [0]으로 현재 활성 입력창을 씁니다.
const subInputEl  = ref(null)

// startAddSub : 📁 폴더 버튼 클릭 시 해당 부모 메뉴 아래에 입력 폼을 엽니다.
// 이미 열린 부모의 폴더 버튼을 다시 누르면 폼을 닫습니다. (토글 방식)
async function startAddSub(parentKey) {
  if (addingSubOf.value === parentKey) {
    cancelAddSub()
    return
  }
  cancelEdit()
  cancelAdd()
  addingSubOf.value = parentKey
  newSubName.value  = ''
  await nextTick()
  // v-for 안의 ref 는 배열이므로 [0] 으로 첫 번째(유일한) 요소에 접근합니다.
  const el = Array.isArray(subInputEl.value) ? subInputEl.value[0] : subInputEl.value
  el?.focus()
}

function cancelAddSub() {
  addingSubOf.value = null
  newSubName.value  = ''
}

async function confirmAddSub() {
  const name = newSubName.value.trim()
  if (!name) return
  try {
    // addBoard(이름, 부모key) : 두 번째 인자로 부모 게시판 key를 넘겨 하위 메뉴로 만듭니다.
    const result = await addBoard(name, addingSubOf.value)
    if (result.ok) {
      cancelAddSub()
    } else {
      alert(result.error)
    }
  } catch {
    alert('서버에 연결할 수 없습니다. 서버가 실행 중인지 확인해주세요.')
  }
}

// ── 게시판 편집 UI 상태 ────────────────────────────────────

const editingKey  = ref(null)
const editName    = ref('')
// editInputEl : v-for 가 두 곳(부모/자식)에 있으므로 Vue 3 가 배열로 수집합니다.
const editInputEl = ref(null)

async function startEdit(board) {
  cancelAdd()
  cancelAddSub()
  editingKey.value = board.key
  editName.value   = board.label
  await nextTick()
  // 배열일 때 [0]으로 첫 번째(현재 활성) 입력창에 접근합니다.
  const el = Array.isArray(editInputEl.value) ? editInputEl.value[0] : editInputEl.value
  el?.focus()
}

function cancelEdit() {
  editingKey.value = null
  editName.value   = ''
}

async function confirmRename(key) {
  const name = editName.value.trim()
  if (!name) return
  try {
    const result = await renameBoard(key, name)
    if (result.ok) {
      cancelEdit()
    } else {
      alert(result.error)
    }
  } catch {
    alert('서버에 연결할 수 없습니다. 서버가 실행 중인지 확인해주세요.')
  }
}

async function confirmDelete(key, label) {
  if (!confirm(`"${label}" 게시판을 삭제하시겠습니까?\n\n이 게시판의 게시글과 첨부파일도 모두 삭제됩니다.`)) return
  try {
    const result = await deleteBoard(key)
    if (result.ok) {
      cancelEdit()
      if (currentBoard.value === key) {
        router.push('/')
      }
    } else {
      alert(result.error)
    }
  } catch {
    alert('서버에 연결할 수 없습니다. 서버가 실행 중인지 확인해주세요.')
  }
}

// ── 메뉴 끌어다 놓기(드래그 앤 드롭) UI 상태 ───────────────
// 편집 모드에서 메뉴 한 줄을 마우스로 집어 다른 최상위 메뉴 위에 놓으면, 그 메뉴의 하위 메뉴로 옮깁니다.
// 반대로 하위 메뉴를 집어 맨 아래 "최상위 메뉴로 꺼내기" 칸에 놓으면, 다시 최상위 메뉴로 나갑니다.
// 브라우저에 원래 들어 있는 끌어다 놓기 기능을 씁니다. (안드로이드의 startDragAndDrop() / OnDragListener 와 같은 역할)
// 실행 순서: onDragStart(집음) → onDragOver(다른 메뉴 위에 올라감, 계속 반복) → onDrop(마우스를 뗌) → onDragEnd(끝)

// draggingBoard : 지금 마우스로 집고 있는 게시판 객체입니다. 예) { key: 'board_1', label: '도어락사용법', ... }
// 집고 있지 않으면 null 입니다.
const draggingBoard = ref(null)
// dropTargetKey : 끌고 있는 메뉴가 지금 올라가 있는 "놓을 곳" 메뉴의 key 입니다. 놓을 곳 위가 아니면 null 입니다.
// 이 값과 key 가 같은 메뉴 묶음에 파란 테두리와 점선 미리보기가 그려집니다.
const dropTargetKey = ref(null)
// dragStartTimer : onDragStart 에서 예약해 둔 setTimeout 의 번호입니다. 끌기가 바로 끝났을 때 예약을 취소하려고 보관합니다.
// let : 나중에 값을 다시 넣을 수 있는 변수입니다. (const 는 다시 넣을 수 없습니다) 화면에 그려지는 값이 아니라서 ref 를 쓰지 않았습니다.
let dragStartTimer = null
// TOP_LEVEL : 맨 아래 "최상위 메뉴로 꺼내기" 칸을 가리키는 고정 값(상수)입니다.
// dropTargetKey 에는 보통 놓을 곳 메뉴의 key 가 들어가는데, 꺼내기 칸은 게시판이 아니라서 key 가 없습니다.
// null 은 이미 "놓을 곳 없음"이라는 뜻으로 쓰고 있어서, 꺼내기 칸을 구분할 값을 따로 정했습니다.
// 게시판 key 는 'project', 'board_123' 같은 모양이라 이 값과 겹치지 않습니다.
const TOP_LEVEL = 'TOP_LEVEL'

// canDrag : 이 메뉴 줄을 마우스로 집을 수 있는지 판단합니다. 아래 4가지가 모두 맞아야 true 입니다. (&& = 그리고)
// 부모 메뉴 줄과 하위 메뉴 줄 양쪽에서 같이 씁니다.
function canDrag(board) {
  return isEditMode.value                // 1) 편집 모드가 켜져 있고
    && isCustomBoard(board.key)          // 2) 직접 추가한 게시판이고 (기본 게시판은 옮길 수 없습니다)
    // 3) 자기 하위 메뉴가 없고 (메뉴는 2단계까지만 그려져서, 하위 메뉴가 딸린 채 옮기면 그 하위 메뉴가 화면에서 사라집니다)
    //    board.children : 부모 메뉴에만 있는 하위 메뉴 배열입니다. 하위 메뉴 객체에는 이 값이 아예 없습니다.
    //    ?.length : children 이 없으면 오류 없이 undefined(값 없음)가 되고, 있으면 배열의 개수가 됩니다.
    //    ! : 뒤의 값이 0 이거나 없으면 true 로 바꿉니다. 그래서 "하위 메뉴가 0개"이거나 "하위 메뉴 줄"이면 통과합니다.
    && !board.children?.length
    && editingKey.value !== board.key    // 4) 이름 변경 폼이 열려 있지 않을 때 (입력창에서 글자를 마우스로 선택하는 동작과 겹치지 않게)
}

// canDropOn : 지금 끌고 있는 메뉴를 targetKey 에 놓을 수 있는지 판단합니다.
// targetKey : 메뉴 묶음이면 그 부모 메뉴의 key, 맨 아래 꺼내기 칸이면 TOP_LEVEL 입니다.
// (화면에서는 아래 규칙만 확인하고, 나머지 규칙은 서버가 한 번 더 검사합니다.)
function canDropOn(targetKey) {
  const dragged = draggingBoard.value
  // 끌고 있는 메뉴가 없으면 놓을 수 없습니다. (파일이나 링크처럼 메뉴가 아닌 것을 끌고 온 경우도 여기서 걸러집니다)
  if (dragged === null) return false
  // 꺼내기 칸 : 지금 하위 메뉴인 것(부모가 있는 것)만 놓을 수 있습니다.
  // !! : 값이 있으면 true, 없으면(null, 빈 글자) false 로 바꿉니다.
  if (targetKey === TOP_LEVEL) return !!dragged.parent_key
  // 메뉴 묶음 : 자기 자신 위에는 놓을 수 없고, 이미 들어가 있는 부모 위에도 놓을 수 없습니다. (옮겨도 달라지는 것이 없으므로)
  return dragged.key !== targetKey && dragged.parent_key !== targetKey
}

// onDragStart : 메뉴 줄을 집어서 끌기 시작하는 순간 실행됩니다.
function onDragStart(event, board) {
  // 집을 수 없는 줄이면 아무것도 하지 않습니다.
  // (메뉴 글자는 링크라서 브라우저가 원래부터 끌 수 있게 해둡니다. 그 경우에도 이 함수가 실행되므로 여기서 걸러냅니다.)
  if (!canDrag(board)) return
  // event.dataTransfer : 끄는 동안 브라우저가 들고 다니는 데이터 상자입니다.
  // effectAllowed = 'move' : 이 끌기가 "이동"임을 브라우저에 알려줍니다.
  event.dataTransfer.effectAllowed = 'move'
  // setData() : 데이터 상자에 값을 넣습니다. 일부 브라우저는 값이 하나라도 들어 있어야 끌기가 시작됩니다.
  event.dataTransfer.setData('text/plain', board.label)
  // setTimeout(함수, 0) : 지금 실행 중인 코드가 모두 끝난 바로 다음에 함수를 실행하도록 예약합니다.
  // 브라우저는 끌기가 시작될 때 집은 줄의 모습을 찍어서 마우스에 붙여 보여줍니다.
  // 여기서 바로 상태를 바꾸면 원래 줄이 흐려진 모습으로 찍히기 때문에, 찍힌 다음에 상태를 바꾸도록 한 박자 늦춥니다.
  dragStartTimer = setTimeout(() => { draggingBoard.value = board }, 0)
}

// onDragOver : 끌고 있는 것이 메뉴 묶음 위에 있는 동안 짧은 간격으로 계속 실행됩니다.
function onDragOver(event, targetKey) {
  if (!canDropOn(targetKey)) return
  // preventDefault() : 브라우저의 기본 동작을 막습니다. 브라우저의 기본 동작은 "여기에는 놓을 수 없음"이라서,
  // 이 줄이 있어야 "놓을 수 있는 곳"이 되고 마우스를 뗐을 때 onDrop 이 실행됩니다.
  event.preventDefault()
  // dropEffect = 'move' : 마우스 옆에 "이동" 표시가 나오게 합니다.
  event.dataTransfer.dropEffect = 'move'
  dropTargetKey.value = targetKey
}

// onDragLeave : 끌고 있는 것이 메뉴 묶음 밖으로 나갈 때 실행됩니다.
function onDragLeave(event, targetKey) {
  // 이 이벤트는 묶음 안에서 다른 요소(부모 줄 → 하위 메뉴 줄 → 미리보기 상자)로 옮겨갈 때도 발생합니다.
  // event.currentTarget : 이 함수가 붙어 있는 요소(메뉴 묶음 div 또는 꺼내기 칸)입니다.
  // event.relatedTarget : 마우스가 새로 들어간 요소입니다.
  // contains() : 괄호 안의 요소가 자기 안에 들어 있으면 true 를 돌려줍니다.
  // 새로 들어간 요소가 아직 이 묶음 안이면 밖으로 나간 것이 아니므로 그대로 둡니다.
  if (event.currentTarget.contains(event.relatedTarget)) return
  // 이미 다른 묶음이 놓을 곳으로 바뀌었을 수 있으므로, 아직 이 묶음이 놓을 곳일 때만 지웁니다.
  if (dropTargetKey.value === targetKey) dropTargetKey.value = null
}

// onDragEnd : 끌기가 끝나면 실행됩니다. 놓을 곳에 놓았을 때, 엉뚱한 곳에 놓았을 때, Esc 로 취소했을 때 모두 실행됩니다.
function onDragEnd() {
  // clearTimeout() : setTimeout 으로 예약해 둔 실행을 취소합니다. 집자마자 바로 놓은 경우를 위한 처리입니다.
  clearTimeout(dragStartTimer)
  draggingBoard.value = null
  dropTargetKey.value = null
}

// onDrop : 놓을 수 있는 메뉴 묶음 위에서 마우스를 떼는 순간 실행됩니다.
function onDrop(event, targetKey) {
  if (!canDropOn(targetKey)) return
  // preventDefault() : 브라우저가 놓인 데이터를 자기 방식대로 처리(예: 링크 주소 열기)하지 않게 막습니다.
  event.preventDefault()
  // 아래 onDragEnd() 가 draggingBoard 를 비우기 전에, 옮길 게시판의 key 를 따로 꺼내둡니다.
  const key = draggingBoard.value.key
  // 파란 테두리와 점선 미리보기를 먼저 지우고 나서 서버에 요청합니다.
  onDragEnd()
  // 삼항연산자(조건 ? A : B) : 꺼내기 칸에 놓았으면 null(부모 없음 = 최상위 메뉴)을, 메뉴 묶음에 놓았으면 그 메뉴의 key 를 새 부모로 보냅니다.
  changeParent(key, targetKey === TOP_LEVEL ? null : targetKey)
}

// changeParent : 게시판의 부모를 바꾸는 요청을 보내고, 실패하면 이유를 알려줍니다.
// 끌어다 놓기(onDrop)와 ↩ 꺼내기 버튼 두 곳에서 같이 씁니다.
// parentKey : 새 부모 게시판의 key. null 이면 최상위 메뉴로 꺼냅니다.
async function changeParent(key, parentKey) {
  try {
    const result = await moveBoard(key, parentKey)
    // 성공하면 useBoards 가 boards 를 바꾸고, boardTree 가 다시 계산되어 화면이 자동으로 바뀝니다.
    // 실패했을 때만 서버가 보낸 이유를 알림창으로 보여줍니다.
    if (!result.ok) alert(result.error)
  } catch {
    alert('서버에 연결할 수 없습니다. 서버가 실행 중인지 확인해주세요.')
  }
}
</script>

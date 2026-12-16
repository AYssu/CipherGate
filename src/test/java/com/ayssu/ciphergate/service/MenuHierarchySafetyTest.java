package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.Menu;
import com.ayssu.ciphergate.mapper.MenuMapper;
import com.ayssu.ciphergate.service.impl.MenuServiceImpl;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;
import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class MenuHierarchySafetyTest {
    private final MenuMapper mapper = mock(MenuMapper.class);
    private final MenuServiceImpl service = new MenuServiceImpl(mapper);
    private final Map<Long, Menu> rows = new HashMap<>();

    @BeforeEach void setup() {
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        when(mapper.selectById(any())).thenAnswer(call -> rows.get(call.getArgument(0)));
        when(mapper.insert(any(Menu.class))).thenReturn(1);
        when(mapper.updateById(any(Menu.class))).thenReturn(1);
        rows.put(1L, menu(1L, 0L, 2));
    }

    private Menu menu(Long id, Long parentId, Integer type) {
        var menu = new Menu(); menu.setId(id); menu.setParentId(parentId); menu.setMenuType(type);
        menu.setMenuName("业务菜单"); menu.setMenuCode("business"); menu.setPath("/business");
        menu.setComponent("BusinessPage"); menu.setIcon("AppstoreOutlined"); menu.setSortOrder(8);
        menu.setVisible(1); menu.setStatus(1); return menu;
    }

    private void noWrites() {
        verify(mapper, never()).insert(any(Menu.class));
        verify(mapper, never()).updateById(any(Menu.class));
    }

    @Test void nonexistentParentCannotBeUsedForCreationOrMove() {
        assertThrows(IllegalArgumentException.class, () -> service.createMenu(menu(null, 99L, 2)));
        assertThrows(IllegalArgumentException.class, () -> service.updateMenu(menu(1L, 99L, 2)));
        noWrites();
    }

    @Test void nonexistentMenuCannotBeMoved() {
        assertThrows(IllegalArgumentException.class, () -> service.updateMenu(menu(99L, 0L, 2)));
        noWrites();
    }

    @Test void menuCannotBecomeItsOwnParent() {
        assertThrows(IllegalArgumentException.class, () -> service.updateMenu(menu(1L, 1L, 2)));
        noWrites();
    }

    @Test void descendantAtAnyDepthCannotBecomeParent() {
        rows.put(2L, menu(2L, 1L, 1)); rows.put(3L, menu(3L, 2L, 2));
        assertThrows(IllegalArgumentException.class, () -> service.updateMenu(menu(1L, 3L, 2)));
        noWrites();
        assertEquals(1L, rows.get(2L).getParentId()); assertEquals(2L, rows.get(3L).getParentId());
    }

    @Test void existingCycleIsRejectedWithoutInfiniteTraversalOrWrites() {
        rows.put(2L, menu(2L, 3L, 1)); rows.put(3L, menu(3L, 2L, 2));
        assertTimeoutPreemptively(Duration.ofSeconds(2), () -> {
            assertThrows(IllegalArgumentException.class, () -> service.updateMenu(menu(1L, 2L, 2)));
            assertThrows(IllegalArgumentException.class, () -> service.createMenu(menu(null, 2L, 2)));
        });
        noWrites();
    }

    @ParameterizedTest @NullSource @ValueSource(ints = {0, 3, 4, -1})
    void onlyDirectoryOrMenuMayBeAParent(Integer invalidType) {
        rows.put(2L, menu(2L, 0L, invalidType));
        assertThrows(IllegalArgumentException.class, () -> service.createMenu(menu(null, 2L, 2)));
        assertThrows(IllegalArgumentException.class, () -> service.updateMenu(menu(1L, 2L, 2)));
        noWrites();
    }

    @Test void negativeParentIdCannotBeWritten() {
        assertThrows(IllegalArgumentException.class, () -> service.createMenu(menu(null, -1L, 2)));
        assertThrows(IllegalArgumentException.class, () -> service.updateMenu(menu(1L, -1L, 2)));
        noWrites();
    }

    @Test void validMovePreservesSubmittedMenuPropertiesAndOtherRelationships() {
        rows.put(2L, menu(2L, 0L, 1)); rows.put(3L, menu(3L, 1L, 2));
        Menu moved = menu(1L, 2L, 2);
        assertTrue(service.updateMenu(moved));
        var saved = ArgumentCaptor.forClass(Menu.class); verify(mapper).updateById(saved.capture());
        assertSame(moved, saved.getValue());
        assertEquals(2L, saved.getValue().getParentId()); assertEquals("business", saved.getValue().getMenuCode());
        assertEquals("/business", saved.getValue().getPath()); assertEquals("BusinessPage", saved.getValue().getComponent());
        assertEquals("AppstoreOutlined", saved.getValue().getIcon()); assertEquals(8, saved.getValue().getSortOrder());
        assertEquals(1L, rows.get(3L).getParentId());
        verify(mapper, never()).insert(any(Menu.class));
    }

    @Test void validRootCreationAppliesDefaultsAndRootMoveIsAllowed() {
        Menu created = new Menu(); created.setMenuName("目录"); created.setMenuType(1);
        assertTrue(service.createMenu(created));
        assertEquals(0L, created.getParentId()); assertEquals(1, created.getVisible());
        assertEquals(1, created.getStatus()); assertEquals(0, created.getSortOrder());
        assertTrue(service.updateMenu(menu(1L, 0L, 2)));
        verify(mapper).insert(created); verify(mapper).updateById(any(Menu.class));
    }
}

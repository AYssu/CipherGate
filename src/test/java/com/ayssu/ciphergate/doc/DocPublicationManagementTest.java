package com.ayssu.ciphergate.doc;

import com.ayssu.ciphergate.doc.dto.*;
import com.ayssu.ciphergate.doc.entity.*;
import com.ayssu.ciphergate.doc.mapper.*;
import com.ayssu.ciphergate.doc.service.DocService;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import org.mockito.ArgumentCaptor;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@SuppressWarnings("unchecked")
class DocPublicationManagementTest {
    DocCategoryMapper categories;
    DocItemMapper items;
    DocAttachmentMapper attachments;
    DocService service;
    DocCategory category;
    DocItem item;

    @BeforeAll static void initializeMybatisMetadata() {
        var config = new MybatisConfiguration();
        for (Class<?> type : List.of(DocCategory.class, DocItem.class, DocAttachment.class)) {
            TableInfoHelper.initTableInfo(new MapperBuilderAssistant(config, "doc-publication-tests"), type);
        }
    }
    @BeforeEach void setup() {
        categories = mock(DocCategoryMapper.class); items = mock(DocItemMapper.class); attachments = mock(DocAttachmentMapper.class);
        service = new DocService(categories, items, attachments);
        category = category(1, 1); item = item(11, 1, 0);
        when(categories.selectById(1L)).thenReturn(category);
        when(items.selectById(11L)).thenReturn(item);
        when(attachments.selectList(any(LambdaQueryWrapper.class))).thenReturn(List.of());
        when(categories.insert(any(DocCategory.class))).thenReturn(1);
        when(categories.updateById(any(DocCategory.class))).thenReturn(1);
        when(items.insert(any(DocItem.class))).thenReturn(1);
        when(items.updateById(any(DocItem.class))).thenReturn(1);
        when(items.update(isNull(), any())).thenReturn(1);
    }

    @Test void inactiveDocumentRemainsEditableInManagementButReaderCannotReadItsContentOrAttachments() {
        DocDetailResponse detail = service.getAdminDocDetail(11L);
        assertEquals("doc-11", detail.getTitle()); assertEquals("private draft", detail.getContent()); assertEquals(0, detail.getStatus());
        verify(items, never()).updateById(any(DocItem.class));
        clearInvocations(attachments);
        assertThrows(IllegalArgumentException.class, () -> service.getDocDetail(11L));
        verifyNoInteractions(attachments); verify(items, never()).updateById(any(DocItem.class));
    }
    @Test void publishedItemInInactiveOrMissingCategoryIsNotReadable() {
        item.setStatus(1); category.setStatus(0);
        assertThrows(IllegalArgumentException.class, () -> service.getDocDetail(11L));
        when(categories.selectById(1L)).thenReturn(null);
        assertThrows(IllegalArgumentException.class, () -> service.getDocDetail(11L));
        verifyNoInteractions(attachments); verify(items, never()).updateById(any(DocItem.class));
    }
    @Test void normalReaderCountsViewsButManagementReadNeverInflatesThem() {
        item.setStatus(1); item.setViewCount(null);
        assertEquals(1L, service.getDocDetail(11L).getViewCount());
        assertEquals(1L, service.getAdminDocDetail(11L).getViewCount());
        verify(items, times(1)).update(isNull(), any());
        verify(items, never()).updateById(any(DocItem.class));
    }
    @Test void publicViewCounterUsesAnAtomicPublishedRowUpdateWithoutRewritingEditorFields() {
        item.setStatus(1);item.setTitle("reader snapshot title");item.setContent("reader snapshot content");
        service.getDocDetail(11L);
        var update = ArgumentCaptor.forClass(LambdaUpdateWrapper.class);
        verify(items).update(isNull(), update.capture());
        assertEquals("view_count = COALESCE(view_count, 0) + 1", update.getValue().getSqlSet());
        String where = update.getValue().getSqlSegment();
        assertTrue(where.contains("id ="));assertTrue(where.contains("status ="));
        assertTrue(update.getValue().getParamNameValuePairs().containsValue(11L));
        assertTrue(update.getValue().getParamNameValuePairs().containsValue(1));
        for (String column : List.of("title", "content", "status", "category_id", "author_name", "updated_at"))
            assertFalse(update.getValue().getSqlSet().contains(column));
        verify(items, never()).updateById(any(DocItem.class));
    }
    @Test void concurrentlyUnpublishedOrDeletedDocumentCannotBeReenabledByItsReader() {
        item.setStatus(1);
        when(items.update(isNull(), any())).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> service.getDocDetail(11L));
        verify(items, never()).updateById(any(DocItem.class));verifyNoInteractions(attachments);
    }
    @Test void categoryListsUseSeparatePublicationAndManagementQueries() {
        when(categories.selectList(any(LambdaQueryWrapper.class))).thenAnswer(invocation -> {
            LambdaQueryWrapper<DocCategory> query = invocation.getArgument(0);
            return query.getSqlSegment().contains("status") ? List.of(category) : List.of(category, category(2, 0));
        });
        assertEquals(List.of(category), service.getAllCategories());
        List<DocCategory> managed = service.getAdminCategories(); assertEquals(2, managed.size()); assertEquals(0, managed.get(1).getStatus());
        var queries = ArgumentCaptor.forClass(LambdaQueryWrapper.class); verify(categories, times(2)).selectList(queries.capture());
        assertTrue(queries.getAllValues().get(0).getSqlSegment().contains("status"));
        assertTrue(queries.getAllValues().get(0).getParamNameValuePairs().containsValue(1));
        assertFalse(queries.getAllValues().get(1).getSqlSegment().contains("status"));
    }
    @Test void publicCategoryItemsAndMenuQueryOnlyPublishedRowsWhileManagementIncludesDrafts() {
        DocItem published = item(12, 1, 1);
        when(items.selectList(any(LambdaQueryWrapper.class))).thenAnswer(invocation -> {
            LambdaQueryWrapper<DocItem> query = invocation.getArgument(0);
            return query.getSqlSegment().contains("status") ? List.of(published) : List.of(published, item);
        });
        when(categories.selectList(any(LambdaQueryWrapper.class))).thenReturn(List.of(category));
        assertEquals(List.of(published), service.getItemsByCategory(1L));
        assertEquals(2, service.getAdminItemsByCategory(1L).size());
        var menu = service.getDocMenu(); assertEquals(1, menu.size()); assertEquals(1, menu.get(0).getItems().size());
        assertEquals(12L, menu.get(0).getItems().get(0).getId());
        var queries = ArgumentCaptor.forClass(LambdaQueryWrapper.class); verify(items, times(3)).selectList(queries.capture());
        assertTrue(queries.getAllValues().get(0).getSqlSegment().contains("status"));
        assertFalse(queries.getAllValues().get(1).getSqlSegment().contains("status"));
        assertTrue(queries.getAllValues().get(2).getSqlSegment().contains("status"));
    }
    @Test void inactiveCategoryPublicListIsEmptyWithoutQueryingDocumentsAndManagementStillWorks() {
        category.setStatus(0); when(items.selectList(any(LambdaQueryWrapper.class))).thenReturn(List.of(item));
        assertTrue(service.getItemsByCategory(1L).isEmpty()); verify(items, never()).selectList(any(LambdaQueryWrapper.class));
        assertEquals(List.of(item), service.getAdminItemsByCategory(1L));
    }
    @Test void categoryStatusCanBeCreatedDisabledThenEnabledAndDisabledAgain() {
        var request = categoryRequest();
        assertEquals(0, service.createCategory(request, 0).getStatus());
        category.setStatus(0);
        assertEquals(1, service.updateCategory(1L, request, 1).getStatus());
        assertEquals(0, service.updateCategory(1L, request, 0).getStatus());
        assertEquals(0, service.updateCategory(1L, request).getStatus());
        verify(categories, times(3)).updateById(category);
    }
    @Test void itemStatusCanBeCreatedDisabledAndToggledBackToPublished() {
        var create = new DocItemCreateRequest(); create.setCategoryId(1L); create.setTitle("new doc"); create.setContent("content");
        assertEquals(0, service.createItem(create, 7L, 0).getStatus());
        assertEquals(1, service.createItem(create, 7L).getStatus());
        var update = itemRequest(); update.setStatus(1); assertEquals(1, service.updateItem(11L, update).getStatus());
        update.setStatus(0); assertEquals(0, service.updateItem(11L, update).getStatus());
        update.setStatus(null); assertEquals(0, service.updateItem(11L, update).getStatus());
    }
    @ParameterizedTest @ValueSource(ints = {-1, 2, 99})
    void invalidStatusNeverInsertsOrUpdatesAnything(int status) {
        var update = itemRequest(); update.setStatus(status);
        assertThrows(IllegalArgumentException.class, () -> service.createCategory(categoryRequest(), status));
        assertThrows(IllegalArgumentException.class, () -> service.updateCategory(1L, categoryRequest(), status));
        assertThrows(IllegalArgumentException.class, () -> service.createItem(new DocItemCreateRequest(), 7L, status));
        assertThrows(IllegalArgumentException.class, () -> service.updateItem(11L, update));
        verifyNoInteractions(categories, items, attachments);
    }
    @Test void missingCategoryOrDocumentCannotBeSavedOrGetAttachments() {
        var create = new DocItemCreateRequest(); create.setCategoryId(99L);
        assertThrows(IllegalArgumentException.class, () -> service.createItem(create, 7L, 0));
        assertThrows(IllegalArgumentException.class, () -> service.getAdminItemsByCategory(99L));
        assertThrows(RuntimeException.class, () -> service.updateCategory(99L, categoryRequest(), 1));
        assertThrows(RuntimeException.class, () -> service.getAdminDocDetail(99L));
        assertThrows(IllegalArgumentException.class, () -> service.addAttachment(99L, "file.txt", "key", 2L, "text/plain"));
        verify(items, never()).insert(any(DocItem.class)); verify(items, never()).updateById(any(DocItem.class));
        verify(attachments, never()).insert(any(DocAttachment.class));
    }
    @Test void rejectedCategoryAndDocumentWritesThrowInsteadOfReportingSuccess() {
        when(categories.insert(any(DocCategory.class))).thenReturn(0);
        when(categories.updateById(any(DocCategory.class))).thenReturn(0);
        when(items.insert(any(DocItem.class))).thenReturn(0); when(items.updateById(any(DocItem.class))).thenReturn(0);
        when(items.update(isNull(), any())).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> service.createCategory(categoryRequest(), 0));
        assertThrows(IllegalStateException.class, () -> service.updateCategory(1L, categoryRequest(), 0));
        var create = new DocItemCreateRequest(); create.setCategoryId(1L);
        assertThrows(IllegalStateException.class, () -> service.createItem(create, 7L, 0));
        assertThrows(IllegalStateException.class, () -> service.updateItem(11L, itemRequest()));
        item.setStatus(1); category.setStatus(1); assertThrows(IllegalStateException.class, () -> service.getDocDetail(11L));
    }
    @Test void missingDeletesAndFailedAttachmentWritesThrowAndNonEmptyCategoryIsProtected() {
        when(items.selectCount(any(LambdaQueryWrapper.class))).thenReturn(0L);
        assertThrows(IllegalArgumentException.class, () -> service.deleteCategory(99L));
        assertThrows(IllegalArgumentException.class, () -> service.deleteItem(99L));
        assertThrows(IllegalArgumentException.class, () -> service.deleteAttachment(99L));
        when(items.selectCount(any(LambdaQueryWrapper.class))).thenReturn(1L);
        assertThrows(RuntimeException.class, () -> service.deleteCategory(1L));
        verify(categories, never()).deleteById(1L);
        when(attachments.insert(any(DocAttachment.class))).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> service.addAttachment(11L, "file.txt", "key", 2L, "text/plain"));
    }

    private static DocCategory category(long id, int status) { var category = new DocCategory(); category.setId(id); category.setName("category-" + id); category.setStatus(status); return category; }
    private static DocItem item(long id, long category, int status) { var item = new DocItem(); item.setId(id); item.setCategoryId(category); item.setTitle("doc-" + id); item.setContent("private draft"); item.setViewCount(0); item.setStatus(status); return item; }
    private static DocCategoryCreateRequest categoryRequest() { var request = new DocCategoryCreateRequest(); request.setName("name"); request.setDescription("description"); return request; }
    private static DocItemUpdateRequest itemRequest() { var request = new DocItemUpdateRequest(); request.setCategoryId(1L); request.setTitle("updated"); request.setContent("new content"); return request; }
}

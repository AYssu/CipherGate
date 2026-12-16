package com.ayssu.ciphergate.doc.service;

import com.ayssu.ciphergate.doc.dto.*;
import com.ayssu.ciphergate.doc.entity.DocAttachment;
import com.ayssu.ciphergate.doc.entity.DocCategory;
import com.ayssu.ciphergate.doc.entity.DocItem;
import com.ayssu.ciphergate.doc.mapper.DocAttachmentMapper;
import com.ayssu.ciphergate.doc.mapper.DocCategoryMapper;
import com.ayssu.ciphergate.doc.mapper.DocItemMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class DocService {

    private final DocCategoryMapper categoryMapper;
    private final DocItemMapper itemMapper;
    private final DocAttachmentMapper attachmentMapper;

    // ==================== Category Operations ====================

    public List<DocCategory> getAllCategories() {
        return categoryMapper.selectList(
            new LambdaQueryWrapper<DocCategory>()
                .eq(DocCategory::getStatus, 1)
                .orderByAsc(DocCategory::getSortOrder)
        );
    }

    /** Management-only listing; callers must enforce document management permission. */
    public List<DocCategory> getAdminCategories() {
        return categoryMapper.selectList(new LambdaQueryWrapper<DocCategory>().orderByAsc(DocCategory::getSortOrder));
    }

    public void requirePublishedAttachment(Long attachmentId) {
        DocAttachment attachment = attachmentMapper.selectById(attachmentId);
        if (attachment == null) throw new IllegalArgumentException("附件不存在");
        DocItem item = itemMapper.selectById(attachment.getDocId());
        DocCategory category = item == null ? null : categoryMapper.selectById(item.getCategoryId());
        if (item == null || !Integer.valueOf(1).equals(item.getStatus()) || category == null || !Integer.valueOf(1).equals(category.getStatus()))
            throw new IllegalArgumentException("附件不存在或未发布");
    }

    public DocCategory getCategoryById(Long id) {
        return categoryMapper.selectById(id);
    }

    public DocCategory createCategory(DocCategoryCreateRequest request) {
        return createCategory(request, 1);
    }

    public DocCategory createCategory(DocCategoryCreateRequest request, Integer status) {
        requireStatus(status);
        DocCategory category = new DocCategory();
        category.setName(request.getName());
        category.setDescription(request.getDescription());
        category.setSortOrder(request.getSortOrder() != null ? request.getSortOrder() : 0);
        category.setStatus(status == null ? 1 : status);
        if (categoryMapper.insert(category) != 1) throw new IllegalStateException("分类保存失败");
        return category;
    }

    @Transactional
    public DocCategory updateCategory(Long id, DocCategoryCreateRequest request) {
        return updateCategory(id, request, null);
    }

    @Transactional
    public DocCategory updateCategory(Long id, DocCategoryCreateRequest request, Integer status) {
        requireStatus(status);
        DocCategory category = categoryMapper.selectById(id);
        if (category == null) {
            throw new RuntimeException("Category not found");
        }
        category.setName(request.getName());
        category.setDescription(request.getDescription());
        if (request.getSortOrder() != null) {
            category.setSortOrder(request.getSortOrder());
        }
        if (status != null) category.setStatus(status);
        if (categoryMapper.updateById(category) != 1) throw new IllegalStateException("分类保存失败");
        return category;
    }

    @Transactional
    public void deleteCategory(Long id) {
        Long itemCount = itemMapper.selectCount(
            new LambdaQueryWrapper<DocItem>()
                .eq(DocItem::getCategoryId, id)
        );
        if (itemCount > 0) {
            throw new RuntimeException("Cannot delete category with existing items");
        }
        if (categoryMapper.deleteById(id) != 1) throw new IllegalArgumentException("分类不存在或已被删除");
    }

    // ==================== Item Operations ====================

    public List<DocMenuResponse> getDocMenu() {
        List<DocCategory> categories = categoryMapper.selectList(
            new LambdaQueryWrapper<DocCategory>()
                .eq(DocCategory::getStatus, 1)
                .orderByAsc(DocCategory::getSortOrder)
        );

        List<DocMenuResponse> menu = new ArrayList<>();
        for (DocCategory category : categories) {
            DocMenuResponse menuResponse = new DocMenuResponse();
            menuResponse.setId(category.getId());
            menuResponse.setName(category.getName());
            menuResponse.setDescription(category.getDescription());

            List<DocItem> items = itemMapper.selectList(
                new LambdaQueryWrapper<DocItem>()
                    .eq(DocItem::getCategoryId, category.getId())
                    .eq(DocItem::getStatus, 1)
            );

            List<DocMenuResponse.DocMenuItem> menuItems = items.stream().map(item -> {
                DocMenuResponse.DocMenuItem menuItem = new DocMenuResponse.DocMenuItem();
                menuItem.setId(item.getId());
                menuItem.setTitle(item.getTitle());
                menuItem.setAuthorName(item.getAuthorName());
                return menuItem;
            }).collect(Collectors.toList());

            menuResponse.setItems(menuItems);
            menu.add(menuResponse);
        }
        return menu;
    }

    @Transactional
    public DocDetailResponse getDocDetail(Long id) {
        return readDocDetail(id, false);
    }

    /** Management previews include inactive documents and do not inflate public view counts. */
    public DocDetailResponse getAdminDocDetail(Long id) {
        return readDocDetail(id, true);
    }

    private DocDetailResponse readDocDetail(Long id, boolean manage) {
        DocItem item = itemMapper.selectById(id);
        if (item == null) {
            throw new RuntimeException("Doc item not found");
        }

        // get category name
        DocCategory category = categoryMapper.selectById(item.getCategoryId());
        if (!manage && (!Integer.valueOf(1).equals(item.getStatus()) || category == null
                || !Integer.valueOf(1).equals(category.getStatus()))) throw new IllegalArgumentException("文档不存在或未发布");
        if (!manage) {
            // A reader must never write its stale title/content/publication status back over an editor's changes.
            if (itemMapper.update(null, new LambdaUpdateWrapper<DocItem>()
                    .eq(DocItem::getId, id).eq(DocItem::getStatus, 1)
                    .setSql("view_count = COALESCE(view_count, 0) + 1")) != 1)
                throw new IllegalStateException("文档状态已变化，请刷新后重试");
            item.setViewCount((item.getViewCount() == null ? 0 : item.getViewCount()) + 1);
        }
        String categoryName = category != null ? category.getName() : null;

        // get attachments
        List<DocAttachment> attachments = attachmentMapper.selectList(
            new LambdaQueryWrapper<DocAttachment>()
                .eq(DocAttachment::getDocId, id)
        );

        List<DocDetailResponse.AttachmentInfo> attachmentInfos = attachments.stream().map(att -> {
            DocDetailResponse.AttachmentInfo info = new DocDetailResponse.AttachmentInfo();
            info.setId(att.getId());
            info.setFileName(att.getFileName());
            info.setFileUrl(att.getFileUrl());
            info.setFileSize(att.getFileSize());
            info.setFileType(att.getFileType());
            info.setDownloadCount(att.getDownloadCount() != null ? (long) att.getDownloadCount() : 0L);
            return info;
        }).collect(Collectors.toList());

        DocDetailResponse response = new DocDetailResponse();
        response.setId(item.getId());
        response.setStatus(item.getStatus());
        response.setCategoryId(item.getCategoryId());
        response.setCategoryName(categoryName);
        response.setTitle(item.getTitle());
        response.setContent(item.getContent());
        response.setAuthorName(item.getAuthorName());
        response.setAuthorGithub(item.getAuthorGithub());
        response.setAuthorQq(item.getAuthorQq());
        response.setAuthorBilibili(item.getAuthorBilibili());
        response.setViewCount(item.getViewCount() != null ? (long) item.getViewCount() : 0L);
        response.setCreatedAt(item.getCreatedAt());
        response.setAttachments(attachmentInfos);

        return response;
    }

    @Transactional
    public DocItem createItem(DocItemCreateRequest request, Long userId) {
        return createItem(request, userId, 1);
    }

    @Transactional
    public DocItem createItem(DocItemCreateRequest request, Long userId, Integer status) {
        requireStatus(status);
        requireCategory(request.getCategoryId());
        DocItem item = new DocItem();
        item.setCategoryId(request.getCategoryId());
        item.setTitle(request.getTitle());
        item.setContent(request.getContent());
        item.setAuthorName(request.getAuthorName());
        item.setAuthorGithub(request.getAuthorGithub());
        item.setAuthorQq(request.getAuthorQq());
        item.setAuthorBilibili(request.getAuthorBilibili());
        item.setStatus(status == null ? 1 : status);
        item.setViewCount(0);
        item.setCreatedBy(userId);
        if (itemMapper.insert(item) != 1) throw new IllegalStateException("文档保存失败");
        return item;
    }

    @Transactional
    public DocItem updateItem(Long id, DocItemUpdateRequest request) {
        requireStatus(request.getStatus());
        requireCategory(request.getCategoryId());
        DocItem item = itemMapper.selectById(id);
        if (item == null) {
            throw new RuntimeException("Doc item not found");
        }
        item.setCategoryId(request.getCategoryId());
        item.setTitle(request.getTitle());
        item.setContent(request.getContent());
        item.setAuthorName(request.getAuthorName());
        item.setAuthorGithub(request.getAuthorGithub());
        item.setAuthorQq(request.getAuthorQq());
        item.setAuthorBilibili(request.getAuthorBilibili());
        if (request.getStatus() != null) {
            item.setStatus(request.getStatus());
        }
        if (itemMapper.updateById(item) != 1) throw new IllegalStateException("文档保存失败");
        return item;
    }

    @Transactional
    public void deleteItem(Long id) {
        // delete attachments first
        attachmentMapper.delete(
            new LambdaQueryWrapper<DocAttachment>()
                .eq(DocAttachment::getDocId, id)
        );
        if (itemMapper.deleteById(id) != 1) throw new IllegalArgumentException("文档不存在或已被删除");
    }

    public List<DocItem> getItemsByCategory(Long categoryId) {
        DocCategory category = categoryMapper.selectById(categoryId);
        if (category == null || !Integer.valueOf(1).equals(category.getStatus())) return List.of();
        return itemMapper.selectList(
            new LambdaQueryWrapper<DocItem>()
                .eq(DocItem::getCategoryId, categoryId)
                .eq(DocItem::getStatus, 1)
        );
    }

    /** Management-only listing; unpublished rows must remain editable/reactivatable. */
    public List<DocItem> getAdminItemsByCategory(Long categoryId) {
        requireCategory(categoryId);
        return itemMapper.selectList(new LambdaQueryWrapper<DocItem>().eq(DocItem::getCategoryId, categoryId));
    }

    private void requireCategory(Long categoryId) {
        if (categoryId == null || categoryMapper.selectById(categoryId) == null) throw new IllegalArgumentException("分类不存在，请刷新后重试");
    }

    private static void requireStatus(Integer status) {
        if (status != null && status != 0 && status != 1) throw new IllegalArgumentException("状态只能为启用或禁用");
    }

    // ==================== Attachment Operations ====================

    public DocAttachment addAttachment(Long docId, String fileName, String fileUrl, Long fileSize, String fileType) {
        if (itemMapper.selectById(docId) == null) throw new IllegalArgumentException("文档不存在，请刷新后重试");
        DocAttachment attachment = new DocAttachment();
        attachment.setDocId(docId);
        attachment.setFileName(fileName);
        attachment.setFileUrl(fileUrl);
        attachment.setFileSize(fileSize);
        attachment.setFileType(fileType);
        attachment.setDownloadCount(0);
        if (attachmentMapper.insert(attachment) != 1) throw new IllegalStateException("附件保存失败");
        return attachment;
    }

    public void deleteAttachment(Long id) {
        if (attachmentMapper.deleteById(id) != 1) throw new IllegalArgumentException("附件不存在或已被删除");
    }

    public DocAttachment getAttachmentById(Long id) {
        return attachmentMapper.selectById(id);
    }

    @Transactional
    public void incrementDownloadCount(Long attachmentId) {
        DocAttachment attachment = attachmentMapper.selectById(attachmentId);
        if (attachment != null) {
            attachment.setDownloadCount(attachment.getDownloadCount() + 1);
            attachmentMapper.updateById(attachment);
        }
    }
}
